/**
 * Fechas de calendario como texto "AAAA-MM-DD", sin horas ni husos.
 * Así una compra del día 29 sigue siendo del 29 en cualquier dispositivo.
 */
export type Fecha = string;

const DIA_MS = 86_400_000;

function aUtc(f: Fecha): number {
  const [a, m, d] = f.split('-').map(Number);
  return Date.UTC(a, m - 1, d);
}

function deUtc(ms: number): Fecha {
  return new Date(ms).toISOString().slice(0, 10);
}

export function esFecha(f: unknown): f is Fecha {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const ms = aUtc(f);
  return !Number.isNaN(ms) && deUtc(ms) === f;
}

/** El día de hoy según el reloj del dispositivo. */
export function hoyLocal(ahora = new Date()): Fecha {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}`;
}

export function sumarDias(f: Fecha, dias: number): Fecha {
  return deUtc(aUtc(f) + dias * DIA_MS);
}

/**
 * Suma meses de fecha a fecha. Si el mes final no tiene ese día, se usa el
 * último del mes (Código Civil, art. 5.1): 29 feb 2024 + 36 meses = 28 feb 2027.
 */
export function sumarMeses(f: Fecha, meses: number): Fecha {
  const [a, m, d] = f.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = total - anio * 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return deUtc(Date.UTC(anio, mes, Math.min(d, ultimo)));
}

/** Días de `desde` a `hasta`. Negativo si `hasta` es anterior. */
export function diasEntre(desde: Fecha, hasta: Fecha): number {
  return Math.round((aUtc(hasta) - aUtc(desde)) / DIA_MS);
}

/** Meses completos de `desde` a `hasta`. */
export function mesesEntre(desde: Fecha, hasta: Fecha): number {
  let n = 0;
  const [a1, m1] = desde.split('-').map(Number);
  const [a2, m2] = hasta.split('-').map(Number);
  n = (a2 - a1) * 12 + (m2 - m1);
  while (n > 0 && sumarMeses(desde, n) > hasta) n--;
  return n;
}

export function maxFecha(...fs: Fecha[]): Fecha {
  return fs.reduce((a, b) => (b > a ? b : a));
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const MESES_ENTEROS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "15 de diciembre de 2026", para las cartas. */
export function fechaLarga(f: Fecha): string {
  const [a, m, d] = f.split('-').map(Number);
  return `${d} de ${MESES_ENTEROS[m - 1]} de ${a}`;
}

export function textoFecha(f: Fecha): string {
  const [a, m, d] = f.split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}
