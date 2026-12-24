/** Junta en renglones las palabras sueltas que da el OCR o un PDF. No depende de nada más. */

export interface Palabra {
  texto: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** De 0 a 100. En un PDF con texto es siempre 100. */
  confianza: number;
}

export interface Linea {
  texto: string;
  confianza: number;
  /** Cuánto se fía el lector de cada palabra. */
  palabras?: Pick<Palabra, 'texto' | 'confianza'>[];
}

export function enLineas(palabras: Palabra[]): Linea[] {
  const utiles = palabras.filter((p) => p.texto.trim() && p.x1 > p.x0 && p.y1 > p.y0);
  const renglones: { palabras: Palabra[] }[] = [];
  const centro = (p: Palabra) => (p.y0 + p.y1) / 2;
  for (const p of [...utiles].sort((a, b) => a.x0 - b.x0)) {
    // Se compara con la palabra más cercana del renglón, así aguanta un papel algo torcido.
    let mejor: { palabras: Palabra[] } | null = null;
    let distancia = Infinity;
    for (const r of renglones) {
      const u = r.palabras[r.palabras.length - 1];
      const d = Math.abs(centro(u) - centro(p));
      const alto = Math.min(u.y1 - u.y0, p.y1 - p.y0);
      const alturas = Math.max(u.y1 - u.y0, p.y1 - p.y0);
      if (d < Math.max(alto * 0.5, alturas * 0.35) && p.x0 > u.x0 && p.x0 > u.x1 - alturas * 0.6 && d < distancia) {
        mejor = r;
        distancia = d;
      }
    }
    if (mejor) mejor.palabras.push(p);
    else renglones.push({ palabras: [p] });
  }
  return renglones
    .sort((a, b) => media(a.palabras.map(centro)) - media(b.palabras.map(centro)))
    .map(({ palabras: ps }) => ({ texto: ps.map((p) => p.texto.trim()).join(' '), confianza: media(ps.map((p) => p.confianza)), palabras: ps.map(({ texto, confianza }) => ({ texto: texto.trim(), confianza })) }));
}

const media = (n: number[]) => n.reduce((a, b) => a + b, 0) / n.length;

export const huella = (t: string) => t.toLowerCase().replace(/[^\p{L}\d]/gu, '');

/** Une las páginas de un ticket. Si dos fotos repiten un trozo, lo deja una sola vez. */
export function unirPaginas(paginas: Linea[][]): Linea[] {
  return paginas.reduce((antes, pagina) => {
    const tope = Math.min(15, antes.length, pagina.length);
    for (let k = tope; k >= 2; k--) {
      const fin = antes.slice(-k).map((l) => huella(l.texto));
      const principio = pagina.slice(0, k).map((l) => huella(l.texto));
      const iguales = fin.filter((t, i) => t && parecidos(t, principio[i])).length;
      if (iguales / k > 0.75 && fin.join('').length > 12) return [...antes, ...pagina.slice(k)];
    }
    return [...antes, ...pagina];
  }, [] as Linea[]);
}

/** Cuántas letras hay que cambiar para pasar de un texto a otro. */
export function distancia(a: string, b: string): number {
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return fila[b.length];
}

export const parecidos = (a: string, b: string) => distancia(a, b) <= Math.floor(Math.max(a.length, b.length) * 0.2);
