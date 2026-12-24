import { esId, leerCompra, TIPOS_ARCHIVO } from '../leer';
import type { Compra } from '../modelo';

/** Dónde está en Drive un archivo de una compra, y su miniatura para verlo sin conexión. */
export interface FichaArchivo {
  drive: string;
  tipo: string;
  nombre: string;
  creado: string;
  /** Imagen pequeña como `data:image/jpeg;base64,…`. Los PDF no tienen. */
  mini: string | null;
}

/** Lo que se guarda en Drive por cada compra: un archivo JSON. */
export interface Sobre {
  formato: number;
  id: string;
  /** Cuándo se borró. Se deja constancia para que los demás dispositivos también la borren. */
  borrada: string | null;
  compra: Compra | null;
  archivos: Record<string, FichaArchivo>;
}

/** 2: incidencias y datos de las reparaciones (0.6). Súbelo si cambias la forma del sobre. Una app antigua no toca los sobres de un formato mayor. */
export const FORMATO = 2;

export class FormatoNuevo extends Error {}

export function leerSobre(t: string): Sobre | null {
  let x: any;
  try {
    x = JSON.parse(t);
  } catch {
    return null;
  }
  if (!x || typeof x !== 'object' || !esId(x.id) || !Number.isInteger(x.formato)) return null;
  if (x.formato > FORMATO) throw new FormatoNuevo();
  if (typeof x.borrada === 'string') return { formato: x.formato, id: x.id, borrada: x.borrada, compra: null, archivos: {} };
  const compra = leerCompra(x.compra);
  if (!compra || compra.id !== x.id) return null;
  const archivos: Sobre['archivos'] = {};
  for (const [id, a] of Object.entries<any>(x.archivos ?? {})) {
    if (!esId(id) || !esId(a?.drive) || !TIPOS_ARCHIVO.includes(a.tipo)) continue;
    const mini = typeof a.mini === 'string' && a.mini.startsWith('data:image/jpeg;base64,') ? a.mini : null;
    archivos[id] = { drive: a.drive, tipo: a.tipo, nombre: String(a.nombre ?? ''), creado: String(a.creado ?? ''), mini };
  }
  return { formato: x.formato, id: x.id, borrada: null, compra, archivos };
}
