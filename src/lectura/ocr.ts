/** Reconoce el texto de una imagen con Tesseract, dentro del dispositivo. */
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { asegurar, nucleo, ruta } from './archivos';
import { aGris, inclinacion, limpiar } from './imagen';
import { enLineas, type Linea, type Palabra } from './lineas';

export interface Lector {
  /** Con `otra`, mira la foto de otra manera: a veces ve lo que la primera vez se salta. */
  leer(imagen: Blob | HTMLCanvasElement, alAvanzar: (parte: number) => void, otra?: boolean): Promise<Linea[]>;
  cerrar(): void;
}

export async function abrirLector(alBajar: (parte: number) => void, corte: AbortSignal): Promise<Lector> {
  const nombreNucleo = await nucleo();
  await asegurar(['worker.min.js', nombreNucleo, 'spa.traineddata.gz'], alBajar, corte);
  let avance: (parte: number) => void = () => {};
  const w: Worker = await createWorker('spa', 1, {
    workerPath: ruta('worker.min.js'),
    workerBlobURL: false,
    corePath: ruta(nombreNucleo),
    langPath: ruta('').replace(/\/$/, ''),
    // Ya lo guarda la app (archivos.ts).
    cacheMethod: 'none',
    logger: (m) => { if (m.status === 'recognizing text') avance(m.progress); },
    errorHandler: () => {},
  });
  await w.setParameters({ user_defined_dpi: '200' });

  const pasada = async (lienzo: HTMLCanvasElement) => {
    const { data } = await w.recognize(lienzo, {}, { text: false, blocks: true });
    const palabras: Palabra[] = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((x) => ({ texto: x.text, ...x.bbox, confianza: x.confidence })))));
    // Manchas y bordes: signos sueltos con poca seguridad.
    const utiles = palabras.filter((p) => p.confianza > 20 && (/[\p{L}\d]/u.test(p.texto) || p.confianza > 60));
    const buenas = utiles.filter((p) => p.confianza > 60 && p.texto.length > 2).length;
    return { palabras: utiles, nota: buenas / Math.max(8, palabras.length) };
  };

  return {
    cerrar: () => void w.terminate(),
    async leer(imagen, alAvanzar, otra = false) {
      await w.setParameters({ tessedit_pageseg_mode: otra ? PSM.SINGLE_COLUMN : PSM.SINGLE_BLOCK });
      const { limpia, dePie, tumbado } = await preparar(imagen);
      const probar = async (giro: number, trozo?: number) => {
        const l = colocar(limpia, giro, giro % 180 ? tumbado : dePie, trozo, otra ? 1200 : 1500);
        const p = await pasada(l);
        l.width = l.height = 0;
        return p;
      };
      avance = alAvanzar;
      let mejor = await probar(0);
      // Si apenas se entiende, puede estar de lado o del revés. Se prueba con un trozo, que es más rápido.
      if (mejor.nota < 0.35) {
        avance = () => {};
        let giro = 0, nota = mejor.nota;
        for (const g of [90, 270, 180]) {
          const p = await probar(g, 0.4);
          if (p.nota > nota) { giro = g; nota = p.nota; }
          if (nota > 0.5) break;
        }
        if (giro) {
          const p = await probar(giro);
          if (p.nota > mejor.nota) mejor = p;
        }
      }
      limpia.width = limpia.height = 0;
      return enLineas(mejor.palabras);
    },
  };
}

function nuevoLienzo(ancho: number, alto: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const l = document.createElement('canvas');
  l.width = Math.max(1, Math.round(ancho));
  l.height = Math.max(1, Math.round(alto));
  const ctx = l.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, l.width, l.height);
  ctx.imageSmoothingQuality = 'high';
  return [l, ctx];
}

/** Gira, endereza y amplía la foto limpia. Con `trozo`, solo la franja central de ese alto. */
function colocar(limpia: HTMLCanvasElement, giro: number, torcido: number, trozo = 1, objetivo = 1500): HTMLCanvasElement {
  const r = ((giro - torcido) * Math.PI) / 180;
  const s = Math.abs(Math.sin(r)), c = Math.abs(Math.cos(r));
  const papel = giro % 180 ? limpia.height : limpia.width;
  // Letra pequeña: Tesseract acierta más si se amplía.
  const escala = Math.min(2.5, (objetivo < 1500 ? objetivo / papel : Math.max(1, objetivo / papel)), Math.sqrt(9_000_000 / (limpia.width * limpia.height)));
  const margen = 20;
  const [l, ctx] = nuevoLienzo((limpia.width * c + limpia.height * s) * escala + margen * 2, (limpia.width * s + limpia.height * c) * escala * trozo + margen * 2);
  ctx.translate(l.width / 2, l.height / 2);
  ctx.rotate(r);
  ctx.scale(escala, escala);
  ctx.drawImage(limpia, -limpia.width / 2, -limpia.height / 2);
  return l;
}

async function preparar(imagen: Blob | HTMLCanvasElement): Promise<{ limpia: HTMLCanvasElement; dePie: number; tumbado: number }> {
  const mapa = imagen instanceof Blob ? await createImageBitmap(imagen, { imageOrientation: 'from-image' }) : imagen;
  const [l, ctx] = nuevoLienzo(mapa.width, mapa.height);
  ctx.drawImage(mapa, 0, 0);
  if ('close' in mapa) mapa.close();
  const g = limpiar(aGris(ctx.getImageData(0, 0, l.width, l.height).data, l.width, l.height));
  l.width = g.ancho;
  l.height = g.alto;
  const px = ctx.createImageData(g.ancho, g.alto);
  for (let i = 0, j = 0; i < g.datos.length; i++, j += 4) { px.data[j] = px.data[j + 1] = px.data[j + 2] = g.datos[i]; px.data[j + 3] = 255; }
  ctx.putImageData(px, 0, 0);
  return { limpia: l, ...inclinacion(g) };
}
