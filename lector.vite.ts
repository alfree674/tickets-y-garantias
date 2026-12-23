/** Pone en `lector/<versión>/` los archivos de Tesseract y pdf.js, para que la app los sirva ella misma. */
import { readdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';
import type { Plugin } from 'vite';

const M = 'node_modules/';
const version = (p: string) => (JSON.parse(readFileSync(`${M}${p}/package.json`, 'utf8')) as { version: string }).version;

export const VERSION_LECTOR = [version('tesseract.js'), version('@tesseract.js-data/spa'), version('pdfjs-dist')].join('-');

const ARCHIVOS: Record<string, string> = {
  'worker.min.js': `${M}tesseract.js/dist/worker.min.js`,
  ...Object.fromEntries(['', 'simd-', 'relaxedsimd-'].map((x) => [`tesseract-core-${x}lstm.wasm.js`, `${M}tesseract.js-core/tesseract-core-${x}lstm.wasm.js`])),
  'spa.traineddata.gz': `${M}@tesseract.js-data/spa/4.0.0_best_int/spa.traineddata.gz`,
  'pdf.min.mjs': `${M}pdfjs-dist/legacy/build/pdf.min.mjs`,
  'pdf.worker.min.mjs': `${M}pdfjs-dist/legacy/build/pdf.worker.min.mjs`,
  ...Object.fromEntries(readdirSync(`${M}pdfjs-dist/wasm`).filter((n) => /^(jbig2|openjpeg|qcms|LICENSE)/.test(n)).map((n) => [`wasm/${n}`, `${M}pdfjs-dist/wasm/${n}`])),
  'LICENCIA-tesseract.txt': `${M}tesseract.js-core/LICENSE`,
  'LICENCIA-pdfjs.txt': `${M}pdfjs-dist/LICENSE`,
};

const TIPOS: Record<string, string> = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.gz': 'application/gzip' };

export function lector(): Plugin {
  const base = `lector/${VERSION_LECTOR}/`;
  return {
    name: 'lector',
    configureServer(s) {
      s.middlewares.use((req, res, next) => {
        const nombre = req.url?.split('?')[0].split(base)[1];
        const origen = nombre && ARCHIVOS[nombre];
        if (!origen) return next();
        res.setHeader('Content-Type', TIPOS[extname(nombre)] ?? 'text/plain');
        res.end(readFileSync(origen));
      });
    },
    generateBundle() {
      for (const [nombre, origen] of Object.entries(ARCHIVOS)) this.emitFile({ type: 'asset', fileName: base + nombre, source: readFileSync(origen) });
    },
  };
}
