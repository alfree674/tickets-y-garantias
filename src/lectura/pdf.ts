/** Lee un PDF. Si lleva texto se usa tal cual; si es un escaneado, sus páginas pasan por el OCR. */
import type { PDFPageProxy } from 'pdfjs-dist';
import { asegurar, ruta } from './archivos';
import { enLineas, type Linea, type Palabra } from './lineas';

const PAGINAS = 5;

export async function leerPdf(bytes: ArrayBuffer, alBajar: (parte: number) => void, corte: AbortSignal, ocr: (l: HTMLCanvasElement) => Promise<Linea[]>): Promise<{ paginas: Linea[][]; conTexto: boolean; cortado: boolean }> {
  await asegurar(['pdf.min.mjs', 'pdf.worker.min.mjs'], alBajar, corte);
  const pdfjs = (await import(/* @vite-ignore */ ruta('pdf.min.mjs'))) as typeof import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = ruta('pdf.worker.min.mjs');
  // pdf.js se queda con los bytes que recibe: se le da una copia.
  const tarea = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), wasmUrl: ruta('wasm/'), isOffscreenCanvasSupported: false });
  try {
    const doc = await tarea.promise;
    const cuantas = Math.min(doc.numPages, PAGINAS);
    const paginas: Linea[][] = [];
    let conTexto = false;
    for (let n = 1; n <= cuantas; n++) {
      corte.throwIfAborted();
      const pagina = await doc.getPage(n);
      const palabras = await palabrasDe(pagina);
      if (palabras.reduce((s, p) => s + p.texto.length, 0) > 40) {
        conTexto = true;
        paginas.push(enLineas(palabras));
      } else {
        const base = pagina.getViewport({ scale: 1 });
        const viewport = pagina.getViewport({ scale: Math.min(4, 1800 / base.width, Math.sqrt(9_000_000 / (base.width * base.height))) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await pagina.render({ canvas, viewport }).promise;
        paginas.push(await ocr(canvas));
        canvas.width = canvas.height = 0;
      }
    }
    return { paginas, conTexto, cortado: doc.numPages > cuantas };
  } finally {
    void tarea.destroy();
  }
}

async function palabrasDe(pagina: PDFPageProxy): Promise<Palabra[]> {
  const { items } = await pagina.getTextContent();
  const vista = pagina.getViewport({ scale: 1 });
  const salida: Palabra[] = [];
  for (const it of items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [x, y] = vista.convertToViewportPoint(it.transform[4], it.transform[5]) as [number, number];
    const alto = it.height || Math.hypot(it.transform[2], it.transform[3]) || 8;
    const letra = it.width / it.str.length;
    for (const m of it.str.matchAll(/\S+/g)) salida.push({ texto: m[0], x0: x + m.index * letra, x1: x + (m.index + m[0].length) * letra, y0: y - alto, y1: y, confianza: 100 });
  }
  return pegar(salida);
}

/** Hay PDF que escriben letra a letra: se juntan los trozos que se tocan. */
function pegar(ps: Palabra[]): Palabra[] {
  const salida: Palabra[] = [];
  for (const p of ps) {
    const u = salida[salida.length - 1];
    if (u && Math.abs(u.y1 - p.y1) < 1 && Math.abs(p.x0 - u.x1) < (p.y1 - p.y0) * 0.08) {
      u.texto += p.texto;
      u.x1 = p.x1;
    } else salida.push({ ...p });
  }
  return salida;
}
