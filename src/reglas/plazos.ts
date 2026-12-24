/** Cálculo de plazos. No sabe nada de pantallas ni de dónde se guardan los datos. */
import type { Compra, Producto } from '../datos/modelo';
import { MOTIVOS_SIN_DESISTIMIENTO } from '../datos/modelo';
import { diasEntre, maxFecha, mesesEntre, sumarDias, sumarMeses, textoFecha, type Fecha } from './fechas';
import datos from './reglas.json';

export type TipoRegla = 'garantia-nuevo' | 'garantia-segunda-mano' | 'garantia-digital' | 'desistimiento';

export interface Regla {
  id: string;
  tipo: TipoRegla;
  titulo: string;
  cantidad: number;
  unidad: 'meses' | 'dias';
  /** Solo segunda mano: lo mínimo que se puede pactar. */
  minimoPactable?: number;
  cuentaDesde: 'entrega';
  vigenteDesde: Fecha;
  vigenteHasta: Fecha | null;
  norma: string;
  /** Artículos de los que sale, con el identificador del BOE. Los usa la vigilancia de la ley. */
  articulos: string[];
  fuente: string;
  comprobadaEn: string;
  ultimaComprobacion: Fecha;
  aprobada: boolean;
}

export const REGLAS = datos.reglas as Regla[];

export type Origen = 'legal' | 'tienda' | 'comercial' | 'corregida';

export interface Opcion {
  origen: Origen;
  fecha: Fecha;
  /** De dónde sale la fecha, en palabras. */
  detalle: string;
  reglaId?: string;
}

export interface Plazo {
  /** Último día, incluido. Null si no hay plazo o no se conoce. */
  fecha: Fecha | null;
  /** La opción aplicada: la más favorable, o la corregida a mano. */
  aplicada: Opcion | null;
  opciones: Opcion[];
  /** Por qué no hay plazo legal o qué dato falta. */
  notas: string[];
  /** La tienda ofrece menos de lo que marca la ley. */
  discrepancias: string[];
}

export function reglaVigente(tipo: TipoRegla, fechaCompra: Fecha, reglas = REGLAS): { regla: Regla | null; pendiente: boolean } {
  const vigentes = reglas.filter(
    (r) => r.tipo === tipo && r.vigenteDesde <= fechaCompra && (!r.vigenteHasta || fechaCompra <= r.vigenteHasta),
  );
  const regla = vigentes.find((r) => r.aprobada) ?? null;
  return { regla, pendiente: !regla && vigentes.length > 0 };
}

export const cantidadTexto = (n: number, unidad: 'meses' | 'dias') => {
  if (unidad === 'dias') return n === 1 ? '1 día' : `${n} días`;
  if (n % 12 === 0) return n === 12 ? '1 año' : `${n / 12} años`;
  return n === 1 ? '1 mes' : `${n} meses`;
};

const SIN_ENTREGA = 'Falta la fecha de entrega: el plazo cuenta desde que lo recibes.';
const ENTRE_PARTICULARES = 'Compra entre particulares: no se aplican los plazos de consumo.';

export function fechaEntrega(c: Compra, p: Producto): Fecha | null {
  return p.entrega ?? (c.canal === 'fisica' ? c.fecha : null);
}

function elegir(opciones: Opcion[], notas: string[], discrepancias: string[], corregida: Fecha | null): Plazo {
  let aplicada: Opcion | null = null;
  // A igual fecha gana la primera, que es la legal.
  for (const o of opciones) if (!aplicada || o.fecha > aplicada.fecha) aplicada = o;
  if (corregida) aplicada = { origen: 'corregida', fecha: corregida, detalle: 'Fecha puesta por ti' };
  return { fecha: aplicada?.fecha ?? null, aplicada, opciones, notas, discrepancias };
}

export function plazoDevolucion(c: Compra, p: Producto, reglas = REGLAS): Plazo {
  const opciones: Opcion[] = [];
  const notas: string[] = [];
  const discrepancias: string[] = [];
  const particular = c.vendedor === 'particular';
  let legal: Fecha | null = null;
  let legalSinFecha = false;

  if (particular) notas.push(ENTRE_PARTICULARES);
  else if (c.canal === 'fisica') notas.push('En tienda física la ley no obliga a aceptar devoluciones: depende de la tienda.');
  else if (p.sinDesistimiento) notas.push(`Sin devolución legal: ${MOTIVOS_SIN_DESISTIMIENTO[p.sinDesistimiento].toLowerCase()}.`);
  else {
    const { regla } = reglaVigente('desistimiento', c.fecha, reglas);
    if (!regla) notas.push('No hay regla de devolución para esa fecha de compra.');
    else {
      // Contenido digital: cuenta desde el contrato. Bienes: desde la entrega, y
      // si el pedido llega en partes, desde la última (art. 104).
      const fisicos = c.productos.filter((x) => x.clase === 'fisico' && !x.sinDesistimiento);
      const entregas = fisicos.map((x) => x.entrega);
      const base = p.clase === 'digital' ? c.fecha : entregas.includes(null) ? null : maxFecha(...(entregas as Fecha[]));
      if (!base) {
        legalSinFecha = true;
        notas.push(p.entrega ? 'Falta por llegar parte del pedido: el plazo cuenta desde la última entrega.' : SIN_ENTREGA);
      } else {
        legal = regla.unidad === 'dias' ? sumarDias(base, regla.cantidad) : sumarMeses(base, regla.cantidad);
        const desde = p.clase === 'digital' ? 'la compra' : base === p.entrega ? 'la entrega' : 'la última entrega del pedido';
        opciones.push({ origen: 'legal', fecha: legal, reglaId: regla.id, detalle: `${cantidadTexto(regla.cantidad, regla.unidad)} desde ${desde}, por compra a distancia` });
      }
    }
  }

  const d = c.condiciones.devolucion;
  const quien = particular ? 'el vendedor' : 'la tienda';
  if (d.tipo === 'desconocida') notas.push(`No has indicado la política de devolución ${particular ? 'del vendedor' : 'de la tienda'}.`);
  if (d.tipo === 'no') {
    notas.push(`Según las condiciones, ${quien} no admite devoluciones.`);
    if (legal || legalSinFecha) discrepancias.push('La tienda dice que no admite devoluciones, pero en compras a distancia la ley sí te deja devolver.');
  }
  let tienda: Opcion | null = null;
  if (d.tipo === 'dias') {
    const base = d.desde === 'compra' ? c.fecha : fechaEntrega(c, p);
    if (base) tienda = { origen: 'tienda', fecha: sumarDias(base, d.dias), detalle: `${cantidadTexto(d.dias, 'dias')} desde la ${d.desde}, según ${quien}` };
    else if (!notas.includes(SIN_ENTREGA)) notas.push(SIN_ENTREGA);
  }
  if (d.tipo === 'hasta') tienda = { origen: 'tienda', fecha: d.fecha, detalle: `Fecha límite, según ${quien}` };
  if (tienda) {
    opciones.push(tienda);
    if (legal && tienda.fecha < legal) discrepancias.push(`La tienda dice ${textoFecha(tienda.fecha)}, menos que el mínimo legal. Vale el legal.`);
  }
  return elegir(opciones, notas, discrepancias, p.correcciones.devolucion);
}

/** Suma al plazo el tiempo en reparación. Solo cuentan las hechas en garantía (art. 122) y que empiezan dentro de él. */
export function sumarReparaciones(fin: Fecha, reparaciones: Producto['reparaciones'], hoy: Fecha): { fecha: Fecha; dias: number } {
  let fecha = fin;
  let dias = 0;
  let cubierto: Fecha | null = null;
  for (const r of reparaciones.filter((x) => x.enGarantia).sort((a, b) => a.desde.localeCompare(b.desde))) {
    if (r.desde > fecha) break;
    const desde: Fecha = cubierto && cubierto > r.desde ? cubierto : r.desde;
    const hasta = r.hasta ?? maxFecha(hoy, r.desde);
    if (hasta <= desde) continue;
    const n = diasEntre(desde, hasta);
    fecha = sumarDias(fecha, n);
    dias += n;
    cubierto = hasta;
  }
  return { fecha, dias };
}

export function plazoGarantia(c: Compra, p: Producto, hoy: Fecha, reglas = REGLAS): Plazo {
  const opciones: Opcion[] = [];
  const notas: string[] = [];
  const discrepancias: string[] = [];
  const particular = c.vendedor === 'particular';
  const entrega = fechaEntrega(c, p);
  const tienda = c.condiciones.garantiaMeses;
  if (!entrega) notas.push(SIN_ENTREGA);

  if (particular) notas.push(ENTRE_PARTICULARES);
  else {
    const tipo: TipoRegla = p.clase === 'digital' ? 'garantia-digital' : p.estado === 'segunda' ? 'garantia-segunda-mano' : 'garantia-nuevo';
    const { regla, pendiente } = reglaVigente(tipo, c.fecha, reglas);
    if (!regla) {
      notas.push(
        pendiente
          ? 'La regla para esa fecha de compra está pendiente de aprobar. Pon la fecha a mano.'
          : 'No hay regla de garantía para esa fecha de compra. Pon la fecha a mano.',
      );
    } else {
      let meses = regla.cantidad;
      let detalle = `${cantidadTexto(meses, regla.unidad)} desde la entrega`;
      if (regla.minimoPactable) {
        if (tienda === null) notas.push('Segunda mano: son 3 años, salvo que pactaras menos (mínimo 1 año). Si lo hiciste, indícalo en las condiciones.');
        else if (tienda < regla.cantidad) {
          meses = Math.max(tienda, regla.minimoPactable);
          detalle = `${cantidadTexto(meses, regla.unidad)} desde la entrega, ${tienda < meses ? 'mínimo legal en segunda mano' : 'pactados con la tienda'}`;
        }
      }
      if (tienda !== null && tienda < meses) {
        discrepancias.push(`La tienda dice ${cantidadTexto(tienda, 'meses')} de garantía, menos que el mínimo legal. Vale el legal.`);
      }
      if (entrega) {
        const { fecha, dias } = sumarReparaciones(sumarMeses(entrega, meses), p.reparaciones, hoy);
        if (dias) detalle += `, más ${cantidadTexto(dias, 'dias')} en reparación`;
        opciones.push({ origen: 'legal', fecha, detalle, reglaId: regla.id });
      }
    }
  }

  if (entrega && tienda) {
    opciones.push({
      origen: 'tienda',
      fecha: sumarMeses(entrega, tienda),
      detalle: `${cantidadTexto(tienda, 'meses')} desde la entrega, según ${particular ? 'el vendedor' : 'la tienda'}`,
    });
  }
  if (entrega && p.comercial) {
    opciones.push({
      origen: 'comercial',
      fecha: sumarMeses(entrega, p.comercial.meses),
      detalle: `${cantidadTexto(p.comercial.meses, 'meses')} desde la entrega, garantía comercial de ${p.comercial.quien || 'la marca'}`,
    });
  }
  return elegir(opciones, notas, discrepancias, p.correcciones.garantia);
}

/** Está en reparación en garantía: el plazo legal no corre. */
export const enPausa = (p: Producto) => !p.salida && p.reparaciones.some((r) => r.hasta === null && r.enGarantia);

export type Estado = 'pronto' | 'plazo' | 'reparacion' | 'vencida' | 'sin' | 'devuelto' | 'vendido';

export interface Situacion {
  estado: Estado;
  devolucion: Plazo;
  garantia: Plazo;
  /** El siguiente plazo que se acaba. */
  proximo: { que: 'devolucion' | 'garantia'; fecha: Fecha; dias: number } | null;
}

/** A partir de cuántos días se considera que algo vence pronto. */
export const DIAS_PRONTO = 30;

export function situacion(c: Compra, p: Producto, hoy: Fecha, reglas = REGLAS): Situacion {
  const devolucion = plazoDevolucion(c, p, reglas);
  const garantia = plazoGarantia(c, p, hoy, reglas);
  const activa = (f: Fecha | null): f is Fecha => f !== null && f >= hoy;
  let proximo: Situacion['proximo'] = null;
  for (const [que, plazo] of [['devolucion', devolucion], ['garantia', garantia]] as const) {
    if (activa(plazo.fecha) && (!proximo || plazo.fecha < proximo.fecha)) {
      proximo = { que, fecha: plazo.fecha, dias: diasEntre(hoy, plazo.fecha) };
    }
  }
  let estado: Estado;
  if (p.salida) estado = p.salida.tipo;
  else if (p.reparaciones.some((r) => r.hasta === null)) estado = 'reparacion';
  else if (proximo) estado = proximo.dias <= DIAS_PRONTO ? 'pronto' : 'plazo';
  else estado = garantia.fecha ? 'vencida' : 'sin';
  return { estado, devolucion, garantia, proximo };
}

/** "6 días", "14 meses", "hoy". */
export function cuentaAtras(hoy: Fecha, fecha: Fecha): string {
  const dias = diasEntre(hoy, fecha);
  if (dias === 0) return 'Hoy';
  if (dias <= 60) return cantidadTexto(dias, 'dias');
  return `${mesesEntre(hoy, fecha)} meses`;
}

/** Meses sin comprobar las reglas a partir de los cuales se avisa. */
export const MESES_AVISO_REGLAS = 6;

/** La comprobación automática (`automatica`) mira todas las reglas a la vez. */
export function reglasSinComprobar(hoy: Fecha, reglas = REGLAS, automatica: Fecha = ''): boolean {
  return reglas.some((r) => sumarMeses(maxFecha(r.ultimaComprobacion, automatica), MESES_AVISO_REGLAS) < hoy);
}
