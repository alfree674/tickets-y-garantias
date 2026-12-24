/** Lee datos que vienen de fuera (Drive o una copia) y completa lo que falte. */
import { esFecha } from '../reglas/fechas';
import { compraVacia, incidenciaVacia, MOTIVOS, MOTIVOS_SIN_DESISTIMIENTO, productoVacio, reparacionVacia, RESULTADOS, type Base, type Compra, type Condiciones, type Incidencia, type Pide, type Producto } from './modelo';

type Suelto = Record<string, unknown>;
const objeto = (x: unknown): Suelto => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Suelto) : {});
const texto = (x: unknown) => (typeof x === 'string' ? x : '');
const fecha = (x: unknown) => (typeof x === 'string' && esFecha(x) ? x : null);
const entero = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 ? (x as number) : null);
const meses = (x: unknown) => entero(x) || null;
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
export const esId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{1,64}$/.test(x);
const ids = (x: unknown) => lista(x).filter(esId);

/** Tipos que la app sabe guardar. Un SVG o un HTML podrían llevar código. */
export const TIPOS_ARCHIVO = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

function leerDevolucion(x: unknown): Condiciones['devolucion'] {
  const d = objeto(x);
  const dias = entero(d.dias);
  const f = fecha(d.fecha);
  if (d.tipo === 'no') return { tipo: 'no' };
  if (d.tipo === 'dias' && dias) return { tipo: 'dias', dias, desde: d.desde === 'entrega' ? 'entrega' : 'compra' };
  if (d.tipo === 'hasta' && f) return { tipo: 'hasta', fecha: f };
  return { tipo: 'desconocida' };
}

const BASES: Base[] = ['desistir', 'politica', 'legal', 'repetida', 'tienda', 'comercial', 'corregida', 'ninguna'];
const PIDE: Pide[] = ['reparacion', 'sustitucion', 'rebaja', 'dinero'];
const uno = <T extends string>(x: unknown, opciones: T[]): T | null => (opciones.includes(x as T) ? (x as T) : null);

function leerIncidencia(x: unknown): Incidencia | null {
  const i = objeto(x);
  const visto = fecha(i.visto);
  if (!esId(i.id) || !visto) return null;
  const cerrada = objeto(i.cerrada);
  const dia = fecha(cerrada.fecha);
  return {
    ...incidenciaVacia(visto),
    id: i.id,
    problema: texto(i.problema),
    base: uno(i.base, BASES) ?? 'ninguna',
    pide: uno(i.pide, PIDE) ?? 'reparacion',
    motivo: uno(i.motivo, Object.keys(MOTIVOS) as (keyof typeof MOTIVOS)[]),
    carta: typeof i.carta === 'string' ? i.carta : null,
    enviada: fecha(i.enviada),
    archivos: ids(i.archivos),
    notas: lista(i.notas).map(objeto).flatMap((n) => {
      const f = fecha(n.fecha);
      return f ? [{ fecha: f, texto: texto(n.texto) }] : [];
    }),
    cerrada: dia ? { fecha: dia, resultado: uno(cerrada.resultado, Object.keys(RESULTADOS) as (keyof typeof RESULTADOS)[]) ?? 'otro' } : null,
  };
}

function leerProducto(x: unknown): Producto | null {
  const p = objeto(x);
  if (!esId(p.id)) return null;
  const docs = objeto(p.docs);
  const comercial = objeto(p.comercial);
  const salida = objeto(p.salida);
  const correcciones = objeto(p.correcciones);
  const fechaSalida = fecha(salida.fecha);
  return {
    ...productoVacio(),
    id: p.id,
    nombre: texto(p.nombre),
    centimos: entero(p.centimos),
    entrega: fecha(p.entrega),
    estado: p.estado === 'segunda' ? 'segunda' : 'nuevo',
    clase: p.clase === 'digital' ? 'digital' : 'fisico',
    sinDesistimiento: Object.keys(MOTIVOS_SIN_DESISTIMIENTO).includes(texto(p.sinDesistimiento)) ? (p.sinDesistimiento as Producto['sinDesistimiento']) : null,
    comercial: meses(comercial.meses) ? { meses: meses(comercial.meses)!, quien: texto(comercial.quien) } : null,
    categoria: texto(p.categoria),
    serie: texto(p.serie),
    notas: texto(p.notas),
    foto: esId(p.foto) ? p.foto : null,
    docs: { garantia: ids(docs.garantia), montaje: ids(docs.montaje), uso: ids(docs.uso) },
    reparaciones: lista(p.reparaciones).map(objeto).flatMap((r) => {
      const desde = fecha(r.desde);
      // Las de antes de la versión 0.6 no decían quién la hacía: se contaban como garantía.
      return desde ? [{ ...reparacionVacia(desde), hasta: fecha(r.hasta), enGarantia: r.enGarantia !== false, notas: texto(r.notas), incidencia: esId(r.incidencia) ? r.incidencia : null }] : [];
    }),
    incidencias: lista(p.incidencias).map(leerIncidencia).filter((i) => i !== null),
    salida: fechaSalida && (salida.tipo === 'devuelto' || salida.tipo === 'vendido') ? { tipo: salida.tipo, fecha: fechaSalida } : null,
    correcciones: { devolucion: fecha(correcciones.devolucion), garantia: fecha(correcciones.garantia) },
  };
}

/** Devuelve null si no se reconoce como una compra. */
export function leerCompra(x: unknown): Compra | null {
  const c = objeto(x);
  const f = fecha(c.fecha);
  const productos = lista(c.productos).map(leerProducto).filter((p) => p !== null);
  if (!esId(c.id) || !f || !productos.length) return null;
  const d = objeto(c.condiciones);
  return {
    ...compraVacia(f),
    id: c.id,
    rev: entero(c.rev) ?? 0,
    creada: texto(c.creada),
    modificada: texto(c.modificada),
    prueba: c.prueba === true,
    tienda: texto(c.tienda),
    canal: c.canal === 'online' ? 'online' : 'fisica',
    vendedor: c.vendedor === 'particular' ? 'particular' : 'profesional',
    ticket: ids(c.ticket),
    condiciones: { devolucion: leerDevolucion(d.devolucion), garantiaMeses: meses(d.garantiaMeses), texto: texto(d.texto), consultadas: fecha(d.consultadas), capturas: ids(d.capturas) },
    productos,
  };
}

function ordenado(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(ordenado);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, ordenado(v)]));
  return x;
}

/** Compara lo que ha escrito el usuario, sin contar cuándo ni cuántas veces se guardó. */
export function mismoContenido(a: Compra, b: Compra): boolean {
  const limpia = (c: Compra) => JSON.stringify(ordenado({ ...c, rev: 0, creada: '', modificada: '' }));
  return limpia(a) === limpia(b);
}
