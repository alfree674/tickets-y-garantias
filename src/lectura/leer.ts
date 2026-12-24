/** Lee los archivos de un ticket y devuelve lo que ha entendido. */
import { original } from '../datos/imagenes';
import type { Aprendido } from '../datos/aprendido';
import type { Archivo } from '../datos/modelo';
import type { Fecha } from '../reglas/fechas';
import { interpretar, type Lectura } from './interpretar';
import { unirPaginas, type Linea } from './lineas';
import { abrirLector, type Lector } from './ocr';
import { leerPdf } from './pdf';

export type Paso = { que: 'bajar' | 'leer'; parte: number; pagina: number; total: number };

export async function leerTicket(
  archivos: Archivo[],
  opciones: { hoy: Fecha; tiendas: string[]; aprendido?: Aprendido; corte: AbortSignal; alAvanzar(p: Paso): void },
): Promise<{ lectura: Lectura; texto: string }> {
  const { corte } = opciones;
  let lector: Lector | null = null;
  let i = 0;
  const avisar = (que: Paso['que'], parte: number) => { if (!corte.aborted) opciones.alAvanzar({ que, parte, pagina: i + 1, total: archivos.length }); };
  const bajar = (x: number) => avisar('bajar', x);
  // Al cancelar, se para también lo que esté leyendo.
  const parar = new Promise<never>((_, no) => corte.addEventListener('abort', () => { lector?.cerrar(); no(corte.reason); }, { once: true }));
  parar.catch(() => {});
  let otra = false;
  let usado = false;
  const ocr = async (imagen: Blob | HTMLCanvasElement) => {
    usado = true;
    lector ??= await abrirLector(bajar, corte);
    corte.throwIfAborted();
    avisar('leer', 0);
    return Promise.race([lector.leer(imagen, (x) => avisar('leer', x), otra), parar]);
  };
  const pasada = async () => {
    const paginas: Linea[][] = [];
    let pdf = true;
    let cortado = false;
    for (i = 0; i < archivos.length; i++) {
      corte.throwIfAborted();
      avisar('leer', 0);
      const a = archivos[i];
      if (a.tipo === 'application/pdf') {
        const r = await Promise.race([leerPdf(a.bytes, bajar, corte, ocr), parar]);
        paginas.push(...r.paginas);
        pdf &&= r.conTexto;
        cortado ||= r.cortado;
      } else {
        pdf = false;
        paginas.push(await ocr(original(a.id) ?? new Blob([a.bytes], { type: a.tipo })));
      }
    }
    const lineas = unirPaginas(paginas);
    const lectura = interpretar(lineas, { ...opciones, pdf });
    if (cortado) lectura.avisos.push('El PDF es largo. Solo se han leído las 5 primeras páginas.');
    return { lectura, texto: lineas.map((l) => l.texto).join('\n') };
  };
  try {
    const primera = await pasada();
    if (primera.lectura.cuadra || !usado) return primera;
    // La suma no da el total: se lee otra vez de otra manera y se queda la mejor.
    otra = true;
    const segunda = await pasada();
    if (!segunda.lectura.cuadra) return { ...primera, lectura: completar(primera.lectura, segunda.lectura) };
    return { ...segunda, lectura: completar(segunda.lectura, primera.lectura) };
  } finally {
    (lector as Lector | null)?.cerrar();
  }
}

/** Rellena con la otra lectura lo que a la buena le falte. Los productos no se mezclan. */
function completar(buena: Lectura, otra: Lectura): Lectura {
  const mejor = <T extends { dudoso: boolean }>(a: T | null, b: T | null) => (!a || (a.dudoso && b && !b.dudoso) ? b : a);
  return {
    ...buena,
    tienda: mejor(buena.tienda, otra.tienda),
    fecha: mejor(buena.fecha, otra.fecha),
    devolucion: buena.devolucion ?? otra.devolucion,
    online: buena.online || otra.online,
    tarjeta: buena.tarjeta || otra.tarjeta,
  };
}
