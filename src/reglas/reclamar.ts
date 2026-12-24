/** Con qué derecho se puede reclamar un fallo y qué plazos corren después. No mueve las fechas de la ficha. */
import type { Base, Compra, Incidencia, Pide, Producto } from '../datos/modelo';
import { maxFecha, sumarDias, sumarMeses, textoFecha, type Fecha } from './fechas';
import { cantidadTexto, fechaEntrega, plazoDevolucion, plazoGarantia, REGLAS, sumarReparaciones, type Origen, type Regla } from './plazos';
import datos from './reglas.json';

export type TipoReclamar = 'respuesta' | 'misma-averia' | 'presuncion' | 'presuncion-digital' | 'prescripcion' | 'reembolso';

export interface ReglaReclamar extends Omit<Regla, 'tipo' | 'cuentaDesde' | 'comprobadaEn' | 'aprobada'> {
  tipo: TipoReclamar;
  /** En palabras, para enseñarlo. */
  cuentaDesde: string;
}

export const REGLAS_RECLAMAR = datos.reclamar as ReglaReclamar[];

function regla(tipo: TipoReclamar, dia: Fecha): ReglaReclamar | null {
  return REGLAS_RECLAMAR.find((r) => r.tipo === tipo && r.vigenteDesde <= dia && (!r.vigenteHasta || dia <= r.vigenteHasta)) ?? null;
}
const sumar = (f: Fecha, r: ReglaReclamar) => (r.unidad === 'dias' ? sumarDias(f, r.cantidad) : sumarMeses(f, r.cantidad));

export interface Via {
  base: Base;
  /** A quién se reclama. */
  a: 'vendedor' | 'marca';
  titulo: string;
  detalle: string;
  /** Hasta cuándo cubre. En `desistir` y `politica`, último día para avisar. */
  hasta: Fecha | null;
}

export interface Cobertura {
  /** De más a menos ventajosa. Vacía si no cubre nada. */
  vias: Via[];
  /** Por qué no cubre, o qué dato falta. */
  notas: string[];
  /** Último día en que se presume que el defecto venía de origen. Null si no se aplica. */
  presuncion: Fecha | null;
}

/** `visto` es el día en que apareció el fallo: es lo que cuenta para la garantía, no el día en que se reclama. */
export function cobertura(c: Compra, p: Producto, visto: Fecha, hoy: Fecha, reglas = REGLAS): Cobertura {
  const vias: Via[] = [];
  const notas: string[] = [];
  const particular = c.vendedor === 'particular';
  const devolucion = plazoDevolucion(c, p, reglas);
  const garantia = plazoGarantia(c, p, hoy, reglas);
  const de = (plazo: typeof garantia, origen: Origen) => plazo.opciones.find((o) => o.origen === origen)?.fecha ?? null;
  /** Una fecha corregida puede acortar cada plazo. Lo que alargue va aparte, porque no se sabe de dónde sale. */
  const tope = (f: Fecha | null, corregida: Fecha | null) => (f && corregida && corregida < f ? corregida : f);

  // 1. Devolver sin dar motivos. Aquí cuenta el día de hoy.
  const desistir = tope(de(devolucion, 'legal'), p.correcciones.devolucion);
  if (desistir && desistir >= hoy) {
    vias.push({ base: 'desistir', a: 'vendedor', hasta: desistir, titulo: 'Devolverlo sin dar motivos', detalle: `Avisa antes de acabar el ${textoFecha(desistir)}. Te devuelven el dinero y el envío normal de ida; la vuelta puede correr de tu cuenta.` });
  } else if (devolucion.fecha && devolucion.fecha >= hoy) {
    vias.push({ base: 'politica', a: 'vendedor', hasta: devolucion.fecha, titulo: particular ? 'Devolverlo, como acordasteis' : 'Devolverlo a la tienda', detalle: `Hasta el ${textoFecha(devolucion.fecha)}. ${devolucion.aplicada!.detalle}.` });
  }

  // 2. Garantía legal.
  const legal = tope(de(garantia, 'legal'), p.correcciones.garantia);
  let presuncion: Fecha | null = null;
  if (legal) {
    const prescribe = regla('prescripcion', c.fecha);
    const caducada = prescribe && sumar(visto, prescribe) < hoy;
    const arreglada = p.reparaciones.filter((r) => r.enGarantia && r.hasta && r.hasta <= visto).map((r) => r.hasta!);
    const averia = regla('misma-averia', c.fecha);
    const repetida = averia && arreglada.length ? sumar(maxFecha(...arreglada), averia) : null;
    // Sin saber cuándo caduca el derecho a reclamar (compras de antes de 2022) no se puede decir que aún cubre.
    if (!prescribe) {
      if (visto <= legal) notas.push('El fallo apareció en garantía, pero en las compras de antes de 2022 solo se podía reclamar durante 3 años desde la entrega (antiguo art. 123.3). La app no te prepara esa reclamación.');
    } else if (caducada) notas.push(`Han pasado más de ${cantidadTexto(prescribe.cantidad, prescribe.unidad)} desde que apareció el fallo: ya no se puede exigir la garantía legal.`);
    else if (visto <= legal) {
      vias.push({ base: 'legal', a: 'vendedor', hasta: legal, titulo: 'Garantía legal', detalle: `Cubre los fallos que aparezcan hasta el ${textoFecha(legal)}. Responde quien te lo vendió, y no te puede cobrar.` });
      const r = regla(p.clase === 'digital' ? 'presuncion-digital' : 'presuncion', c.fecha);
      const entrega = fechaEntrega(c, p);
      if (r && entrega) {
        // En segunda mano, si se pactó una garantía más corta, la presunción también puede serlo.
        const pactada = p.estado === 'segunda' ? c.condiciones.garantiaMeses : null;
        const fin = sumarMeses(entrega, pactada ? Math.min(r.cantidad, Math.max(pactada, 12)) : r.cantidad);
        const conPausa = sumarReparaciones(fin, p.reparaciones, hoy).fecha;
        if (visto <= conPausa) presuncion = conPausa;
      }
    } else if (repetida && visto <= repetida) {
      vias.push({ base: 'repetida', a: 'vendedor', hasta: repetida, titulo: 'El mismo fallo después de repararlo', detalle: `La garantía ha acabado, pero si es el mismo fallo que ya repararon en garantía, la tienda responde hasta el ${textoFecha(repetida)}.` });
    }
  }

  // 3. Lo que prometieron la tienda o la marca, si llega más lejos o es la única garantía.
  const tienda = tope(de(garantia, 'tienda'), p.correcciones.garantia);
  if (tienda && visto <= tienda && (!legal || tienda > legal)) {
    vias.push({ base: 'tienda', a: 'vendedor', hasta: tienda, titulo: particular ? 'Garantía acordada' : 'Garantía de la tienda', detalle: `Cubre hasta el ${textoFecha(tienda)}, con las condiciones que te dieron.` });
  }
  const comercial = tope(de(garantia, 'comercial'), p.correcciones.garantia);
  if (comercial && visto <= comercial) {
    vias.push({ base: 'comercial', a: 'marca', hasta: comercial, titulo: 'Garantía comercial', detalle: `De ${p.comercial!.quien || 'la marca'}, hasta el ${textoFecha(comercial)}. Mira en su documento qué cubre y cómo pedirla.` });
  }
  const corregida = p.correcciones.garantia;
  if (corregida && visto <= corregida && !vias.some((v) => !['desistir', 'politica'].includes(v.base))) {
    vias.push({ base: 'corregida', a: 'vendedor', hasta: corregida, titulo: 'Garantía', detalle: `Hasta el ${textoFecha(corregida)}, la fecha que pusiste tú.` });
  }

  if (!vias.some((v) => !['desistir', 'politica'].includes(v.base))) {
    if (garantia.fecha && visto > garantia.fecha) notas.push(`La garantía acabó el ${textoFecha(garantia.fecha)}, antes de que apareciera el fallo.`);
    else notas.push(...garantia.notas);
    if (particular) notas.push('El Código Civil (arts. 1484 a 1490) deja reclamar a un particular por defectos ocultos hasta 6 meses después de la entrega. Tiene condiciones que la app no comprueba.');
  }
  return { vias, notas, presuncion };
}

/** Qué se puede pedir con cada vía. En las de devolución solo cabe el dinero. */
export function opcionesPide(base: Base, p: Producto): [Pide, string][] {
  if (base === 'desistir' || base === 'politica') return [['dinero', 'El dinero']];
  const digital = p.clase === 'digital';
  return [
    ['reparacion', digital ? 'Que lo arreglen' : 'Reparación'],
    ...(digital ? [] : ([['sustitucion', 'Otro igual']] as [Pide, string][])),
    ['rebaja', 'Una rebaja'],
    ['dinero', 'El dinero'],
  ];
}

/** En la garantía legal, el dinero o la rebaja necesitan un motivo (art. 119). */
export const pideMotivo = (base: Base, pide: Pide) => (base === 'legal' || base === 'repetida') && (pide === 'rebaja' || pide === 'dinero');

/** Hasta cuándo tiene la tienda para contestar o devolver el dinero. Null si la ley no pone plazo. */
export function plazoRespuesta(c: Compra, i: Incidencia): { fecha: Fecha; que: 'responder' | 'reembolsar'; regla: ReglaReclamar } | null {
  if (!i.enviada || c.vendedor === 'particular' || i.base === 'comercial' || i.base === 'ninguna') return null;
  const que = i.base === 'desistir' ? 'reembolsar' : 'responder';
  const r = regla(que === 'reembolsar' ? 'reembolso' : 'respuesta', i.enviada);
  return r && { fecha: sumar(i.enviada, r), que, regla: r };
}

export interface EstadoIncidencia {
  texto: string;
  /** Hay algo que hacer: falta enviarla o la tienda se ha pasado del plazo. */
  aviso: boolean;
}

export function estadoIncidencia(c: Compra, p: Producto, i: Incidencia, hoy: Fecha): EstadoIncidencia {
  if (i.cerrada) return { texto: `Cerrada el ${textoFecha(i.cerrada.fecha)}`, aviso: false };
  if (p.reparaciones.some((r) => r.incidencia === i.id && !r.hasta)) return { texto: 'En reparación', aviso: false };
  if (!i.enviada) return { texto: 'Sin enviar', aviso: true };
  const r = plazoRespuesta(c, i);
  // Si ya se ha apuntado algo después de enviarla, lo normal es que hayan contestado.
  if (!r || (r.que === 'responder' && i.notas.some((n) => n.fecha >= i.enviada!))) return { texto: `Enviada el ${textoFecha(i.enviada)}`, aviso: false };
  const verbo = r.que === 'responder' ? 'responder' : 'devolverte el dinero';
  return r.fecha < hoy
    ? { texto: `Tenían que ${verbo} antes de acabar el ${textoFecha(r.fecha)}`, aviso: true }
    : { texto: `Tienen hasta el ${textoFecha(r.fecha)} para ${verbo}`, aviso: false };
}
