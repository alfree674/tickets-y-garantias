/** Lee un precio escrito a la española o con punto decimal. Devuelve céntimos. */
export function leerPrecio(texto: string): number | null {
  let t = texto.replace(/[€\s]/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function escribirPrecio(centimos: number): string {
  return (centimos / 100).toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
}

export const precioEditable = (centimos: number | null) =>
  centimos === null ? '' : (centimos / 100).toFixed(2).replace('.', ',');

/** Detecta un número de tarjeta de 16 cifras para no guardarlo. */
export function pareceTarjeta(texto: string): boolean {
  for (const [grupo] of texto.matchAll(/(?<!\d)[2-6](?:[ -]?\d){15}(?!\d)/g)) {
    const cifras = grupo.replace(/\D/g, '');
    let suma = 0;
    for (let i = 0; i < 16; i++) {
      let n = Number(cifras[i]);
      if (i % 2 === 0) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
      suma += n;
    }
    if (suma % 10 === 0) return true;
  }
  return false;
}

export const normalizar = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
