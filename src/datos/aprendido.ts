/**
 * Lo que la app aprende de las correcciones del usuario: «si lees esto, pon esto otro».
 * Va aparte de las compras, en el dispositivo y en su Drive. Nunca en el código.
 */
import { normalizar, pareceTarjeta } from './texto';

/** 'palabra' vale en cualquier producto; 'producto' y 'tienda', solo si coincide el nombre entero. */
export type Tipo = 'palabra' | 'producto' | 'tienda';
const TIPOS: Tipo[] = ['palabra', 'producto', 'tienda'];

export interface Entrada {
  /** Lo que hay que poner. Null: el usuario lo ha olvidado, y se guarda para que no vuelva desde otro dispositivo. */
  bien: string | null;
  cuando: string;
}
/** Cada clave es `tipo:lo leído`. */
export type Aprendido = Record<string, Entrada>;

const TOPE = 1000;

/** Forma de comparar nombres: sin mayúsculas, acentos, signos ni «(2 unidades)». */
export const comparable = (t: string) => normalizar(sinCantidad(t)[0]).replace(/[^\p{L}\d]+/gu, ' ').trim();

export function sinCantidad(nombre: string): [string, string] {
  const m = /\s*\(\d+ unidades\)$/.exec(nombre);
  return m ? [nombre.slice(0, m.index), m[0]] : [nombre, ''];
}

export const claveDe = (tipo: Tipo, leido: string) => `${tipo}:${comparable(leido)}`;
export const partes = (clave: string): { tipo: Tipo; leido: string } => ({ tipo: clave.slice(0, clave.indexOf(':')) as Tipo, leido: clave.slice(clave.indexOf(':') + 1) });

/** Junta lo de dos dispositivos. En cada nombre gana lo último que se corrigió, sin importar el orden. */
export function juntar(a: Aprendido, b: Aprendido): Aprendido {
  const x: Aprendido = { ...a };
  for (const [k, e] of Object.entries(b)) {
    const y = x[k];
    if (!y || e.cuando > y.cuando || (e.cuando === y.cuando && String(e.bien) > String(y.bien))) x[k] = e;
  }
  const todas = Object.entries(x).sort(([ka, ea], [kb, eb]) => (ea.cuando === eb.cuando ? (ka < kb ? -1 : 1) : ea.cuando > eb.cuando ? -1 : 1));
  return Object.fromEntries(todas.slice(0, TOPE));
}

export const iguales = (a: Aprendido, b: Aprendido) => {
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => b[x] && a[x].bien === b[x].bien && a[x].cuando === b[x].cuando);
};

/** Null si no tiene la forma esperada. Las entradas sueltas que no valgan se saltan. */
export function leerAprendido(x: unknown): Aprendido | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const r: Aprendido = {};
  for (const [k, e] of Object.entries(x as Record<string, any>)) {
    if (!TIPOS.includes(partes(k).tipo) || k.length > 200 || typeof e?.cuando !== 'string' || Number.isNaN(Date.parse(e.cuando))) continue;
    if (e.bien === null || (typeof e.bien === 'string' && e.bien.trim() && e.bien.length <= 120 && !pareceTarjeta(e.bien))) r[k] = { bien: e.bien, cuando: e.cuando };
  }
  return r;
}
