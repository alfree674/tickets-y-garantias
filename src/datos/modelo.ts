import type { Fecha } from '../reglas/fechas';

/** Una compra es un ticket. Puede tener varios productos. */
export interface Compra {
  id: string;
  /** Sube en cada guardado. Sirve para detectar cambios hechos en otro sitio. */
  rev: number;
  creada: string;
  modificada: string;
  /** Datos de ejemplo: se pueden borrar todos juntos desde Ajustes. */
  prueba: boolean;
  tienda: string;
  fecha: Fecha;
  canal: 'fisica' | 'online';
  vendedor: 'profesional' | 'particular';
  /** Ids de archivos con las fotos o PDF del ticket. */
  ticket: string[];
  condiciones: Condiciones;
  productos: Producto[];
}

/** Lo que ofrece la tienda, copiado por el usuario tal como estaba ese día. */
export interface Condiciones {
  devolucion:
    | { tipo: 'desconocida' }
    | { tipo: 'no' }
    | { tipo: 'dias'; dias: number; desde: 'compra' | 'entrega' }
    | { tipo: 'hasta'; fecha: Fecha };
  /** Garantía de la tienda en meses. En segunda mano, la pactada. */
  garantiaMeses: number | null;
  texto: string;
  /** Día en que se copiaron las condiciones. */
  consultadas: Fecha | null;
  capturas: string[];
}

export interface Producto {
  id: string;
  nombre: string;
  centimos: number | null;
  /** Si falta en una compra física, se usa la fecha de compra. */
  entrega: Fecha | null;
  estado: 'nuevo' | 'segunda';
  clase: 'fisico' | 'digital';
  /** Motivo por el que no se puede devolver una compra a distancia. */
  sinDesistimiento: MotivoSinDesistimiento | null;
  /** Garantía que da el fabricante u otra empresa, aparte de la legal. */
  comercial: { meses: number; quien: string } | null;
  categoria: string;
  serie: string;
  notas: string;
  foto: string | null;
  docs: Record<TipoDocProducto, string[]>;
  reparaciones: Reparacion[];
  incidencias: Incidencia[];
  salida: { tipo: 'devuelto' | 'vendido'; fecha: Fecha } | null;
  /** Fechas puestas a mano. Mandan sobre las calculadas. */
  correcciones: { devolucion: Fecha | null; garantia: Fecha | null };
}

export interface Reparacion {
  desde: Fecha;
  /** Null si sigue allí. */
  hasta: Fecha | null;
  /** La hace la tienda o la marca sin cobrar. Solo estas alargan la garantía. */
  enGarantia: boolean;
  notas: string;
  /** Incidencia de la que viene, si la hay. */
  incidencia: string | null;
}

/** Con qué derecho o acuerdo se reclama. */
export type Base = 'desistir' | 'politica' | 'legal' | 'repetida' | 'tienda' | 'comercial' | 'corregida' | 'ninguna';
export type Pide = 'reparacion' | 'sustitucion' | 'rebaja' | 'dinero';
export type Motivo = keyof typeof MOTIVOS;
export type Resultado = keyof typeof RESULTADOS;

/** Algo que ha fallado y lo que se ha hecho para arreglarlo. */
export interface Incidencia {
  id: string;
  /** Día en que se vio el fallo. */
  visto: Fecha;
  problema: string;
  base: Base;
  pide: Pide;
  /** Por qué se pide dinero sin pasar por la reparación. */
  motivo: Motivo | null;
  /** Texto cambiado a mano. Null si vale el de la plantilla. */
  carta: string | null;
  enviada: Fecha | null;
  /** Fotos del fallo, respuestas y justificantes. */
  archivos: string[];
  notas: { fecha: Fecha; texto: string }[];
  cerrada: { fecha: Fecha; resultado: Resultado } | null;
}

/** Casos en los que la ley permite pedir una rebaja o el dinero (art. 119). */
export const MOTIVOS = {
  repetido: 'Ya lo intentaron arreglar y ha vuelto a fallar',
  negativa: 'No quieren o no pueden arreglarlo',
  tarda: 'Lo pedí y no lo han arreglado en un plazo razonable',
  grave: 'El fallo es muy grave',
} as const;

export const RESULTADOS = {
  reparado: 'Lo han reparado',
  cambiado: 'Me han dado otro',
  rebaja: 'Me han devuelto parte',
  dinero: 'Me han devuelto el dinero',
  rechazada: 'No lo aceptan',
  otro: 'Lo dejo así',
} as const;

export type TipoDocProducto = 'garantia' | 'montaje' | 'uso';
export type TipoDoc = 'ticket' | TipoDocProducto;

export const DOCS: { tipo: TipoDoc; nombre: string }[] = [
  { tipo: 'ticket', nombre: 'Ticket' },
  { tipo: 'garantia', nombre: 'Garantía' },
  { tipo: 'montaje', nombre: 'Montaje' },
  { tipo: 'uso', nombre: 'Uso' },
];

export type MotivoSinDesistimiento = keyof typeof MOTIVOS_SIN_DESISTIMIENTO;

export const MOTIVOS_SIN_DESISTIMIENTO = {
  medida: 'Hecho a medida o personalizado',
  perecedero: 'Se estropea o caduca pronto',
  higiene: 'Precintado por higiene y ya abierto',
  precinto: 'Disco o programa precintado y ya abierto',
  digital: 'Descarga o acceso digital ya empezado',
  fecha: 'Reserva o entrada con fecha fija',
  otro: 'Otra excepción',
} as const;

export const CATEGORIAS = ['Electrodomésticos', 'Electrónica', 'Herramientas', 'Hogar', 'Muebles', 'Ropa', 'Otros'];

export interface Archivo {
  id: string;
  tipo: string;
  nombre: string;
  bytes: ArrayBuffer;
  creado: string;
}

export const nuevoId = () => crypto.randomUUID();

export function productoVacio(): Producto {
  return {
    id: nuevoId(),
    nombre: '',
    centimos: null,
    entrega: null,
    estado: 'nuevo',
    clase: 'fisico',
    sinDesistimiento: null,
    comercial: null,
    categoria: '',
    serie: '',
    notas: '',
    foto: null,
    docs: { garantia: [], montaje: [], uso: [] },
    reparaciones: [],
    incidencias: [],
    salida: null,
    correcciones: { devolucion: null, garantia: null },
  };
}

export const reparacionVacia = (desde: Fecha): Reparacion => ({ desde, hasta: null, enGarantia: true, notas: '', incidencia: null });

export const incidenciaVacia = (visto: Fecha): Incidencia => ({
  id: nuevoId(),
  visto,
  problema: '',
  base: 'ninguna',
  pide: 'reparacion',
  motivo: null,
  carta: null,
  enviada: null,
  archivos: [],
  notas: [],
  cerrada: null,
});

export function compraVacia(hoy: Fecha): Compra {
  return {
    id: nuevoId(),
    rev: 0,
    creada: '',
    modificada: '',
    prueba: false,
    tienda: '',
    fecha: hoy,
    canal: 'fisica',
    vendedor: 'profesional',
    ticket: [],
    condiciones: { devolucion: { tipo: 'desconocida' }, garantiaMeses: null, texto: '', consultadas: null, capturas: [] },
    productos: [productoVacio()],
  };
}

export function idsDeArchivos(c: Compra): string[] {
  return [
    ...c.ticket,
    ...c.condiciones.capturas,
    ...c.productos.flatMap((p) => [...(p.foto ? [p.foto] : []), ...p.docs.garantia, ...p.docs.montaje, ...p.docs.uso, ...p.incidencias.flatMap((i) => i.archivos)]),
  ];
}

export function archivosDe(c: Compra, p: Producto, tipo: TipoDoc): string[] {
  return tipo === 'ticket' ? c.ticket : p.docs[tipo];
}
