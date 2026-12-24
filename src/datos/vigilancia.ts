/** Resultado de la última comprobación automática de la ley (.github/workflows/vigilar-ley.yml). */
import { esFecha, sumarDias, type Fecha } from '../reglas/fechas';

export interface Vigilancia {
  fecha: Fecha;
  /** Artículos que han cambiado y nadie ha revisado todavía. */
  cambios: string[];
  incidencia: string | null;
}

export function leerVigilancia(x: unknown, hoy: Fecha): Vigilancia | null {
  const v = x as Partial<Vigilancia> | null;
  // Se admite un día de más: el flujo y el dispositivo pueden estar en días distintos.
  if (!v || !esFecha(v.fecha) || v.fecha > sumarDias(hoy, 1) || !Array.isArray(v.cambios)) return null;
  return {
    fecha: v.fecha,
    cambios: v.cambios.map(String),
    incidencia: typeof v.incidencia === 'string' && v.incidencia.startsWith('https://github.com/') ? v.incidencia : null,
  };
}

/** Sin conexión devuelve la última descargada, que guarda el service worker. */
export async function traerVigilancia(hoy: Fecha): Promise<Vigilancia | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}vigilancia.json`, { cache: 'no-cache' });
    return r.ok ? leerVigilancia(await r.json(), hoy) : null;
  } catch {
    return null;
  }
}
