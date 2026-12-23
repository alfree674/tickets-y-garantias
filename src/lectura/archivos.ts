/**
 * El lector pesa varios megas. No se descarga al abrir la app, sino la primera vez que se usa,
 * y se queda guardado para usarlo sin conexión. Todo sale de la propia app, nada de otros servidores.
 */
import { relaxedSimd, simd } from 'wasm-feature-detect';

const CACHE = 'archivo-lector';
const carpeta = () => new URL(`lector/${__LECTOR__}/`, document.baseURI).href;
export const ruta = (nombre: string) => carpeta() + nombre;

export class SinLector extends Error {
  constructor() {
    super('Hace falta conexión para descargar el lector. Solo la primera vez.');
    this.name = 'SinLector';
  }
}

export async function nucleo(): Promise<string> {
  return `tesseract-core-${(await relaxedSimd()) ? 'relaxedsimd-' : (await simd()) ? 'simd-' : ''}lstm.wasm.js`;
}

/** Descarga lo que falte. `alBajar` recibe de 0 a 1, y solo se llama si hay algo que descargar. */
export async function asegurar(nombres: string[], alBajar: (parte: number) => void, corte: AbortSignal): Promise<void> {
  // En modo privado puede no haber caché: se descarga igual, cada vez.
  const cache = await globalThis.caches?.open(CACHE).catch(() => null);
  if (!cache) return;
  const faltan: string[] = [];
  for (const n of nombres) if (!(await cache.match(ruta(n)))) faltan.push(ruta(n));
  let hecho = 0;
  for (const url of faltan) {
    alBajar(hecho / faltan.length);
    let r: Response;
    try {
      r = await fetch(url, { signal: corte });
    } catch (e) {
      if (corte.aborted) throw e;
      throw new SinLector();
    }
    if (!r.ok) throw new SinLector();
    await cache.put(url, r).catch(() => {});
    hecho++;
  }
  // Lo de versiones anteriores ya no se usa.
  if (faltan.length) for (const p of await cache.keys()) if (!p.url.startsWith(carpeta())) await cache.delete(p);
}
