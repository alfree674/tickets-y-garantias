/** Reconoce el texto de una imagen con Tesseract, dentro del dispositivo. */
import { createWorker, PSM, type Worker } from 'tesseract.js';
import { asegurar, nucleo, ruta } from './archivos';
import { aGris, limpiar, postura, type Postura } from './imagen';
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
      const { limpia, dePie, tumbado, letra } = await preparar(imagen, otra ? 2_600_000 : 5_000_000);
      const probar = async (giro: number, trozo?: number) => {
        const l = colocar(limpia, giro, giro % 180 ? tumbado : dePie, trozo, letra, otra ? OTRA_LETRA : LETRA);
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

/** Alto en píxeles al que se llevan las letras. Tesseract falla si son muy pequeñas y también si son muy grandes. */
const LETRA = 32;
const OTRA_LETRA = 24;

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
function colocar(limpia: HTMLCanvasElement, giro: number, torcido: number, trozo: number | undefined, letra: number | null, objetivo: number): HTMLCanvasElement {
  const r = ((giro - torcido) * Math.PI) / 180;
  const s = Math.abs(Math.sin(r)), c = Math.abs(Math.cos(r));
  const escala = Math.min(4, letra ? objetivo / letra : 1500 / (giro % 180 ? limpia.height : limpia.width), Math.sqrt(9_000_000 / (limpia.width * limpia.height)));
  const margen = 20;
  const [l, ctx] = nuevoLienzo((limpia.width * c + limpia.height * s) * escala + margen * 2, (limpia.width * s + limpia.height * c) * escala * (trozo ?? 1) + margen * 2);
  ctx.translate(l.width / 2, l.height / 2);
  ctx.rotate(r);
  ctx.scale(escala, escala);
  ctx.drawImage(limpia, -limpia.width / 2, -limpia.height / 2);
  return l;
}

async function preparar(imagen: Blob | HTMLCanvasElement, puntos: number): Promise<Postura & { limpia: HTMLCanvasElement }> {
  const mapa = imagen instanceof Blob ? await createImageBitmap(imagen, { imageOrientation: 'from-image' }) : imagen;
  // Más detalle ayuda con la letra pequeña, pero también mete más ruido y gasta memoria del móvil.
  const e = Math.min(1, Math.sqrt(puntos / (mapa.width * mapa.height)));
  const [l, ctx] = nuevoLienzo(mapa.width * e, mapa.height * e);
  ctx.drawImage(mapa, 0, 0, l.width, l.height);
  if ('close' in mapa) mapa.close();
  const g = limpiar(aGris(ctx.getImageData(0, 0, l.width, l.height).data, l.width, l.height));
  l.width = g.ancho;
  l.height = g.alto;
  const p = postura(g);
  // Se lleva la letra a negro. Si no, junto a un código de barras Tesseract la toma por fondo.
  const fuerza = 255 / Math.max(60, 255 - p.gris);
  const px = ctx.createImageData(g.ancho, g.alto);
  for (let i = 0, j = 0; i < g.datos.length; i++, j += 4) { px.data[j] = px.data[j + 1] = px.data[j + 2] = 255 - (255 - g.datos[i]) * fuerza; px.data[j + 3] = 255; }
  ctx.putImageData(px, 0, 0);
  return { limpia: l, ...p };
}
