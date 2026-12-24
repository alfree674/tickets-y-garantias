/** Copia completa en un ZIP: `datos.json` y una carpeta con las fotos y los PDF. */
import { BlobReader, BlobWriter, configure, TextReader, TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter, type FileEntry } from '@zip.js/zip.js';
import { leerAprendido } from './aprendido';
import type { Almacen } from './almacen';
import { esId, leerCompra, mismoContenido, TIPOS_ARCHIVO } from './leer';
import { idsDeArchivos, type Archivo, type Compra } from './modelo';

configure({ useWebWorkers: false });

/** 2: incidencias y datos de las reparaciones (0.6). */
const FORMATO = 2;
interface Ficha { id: string; nombre: string; tipo: string; creado: string; ruta: string }

export class CopiaNoValida extends Error {}

/** Las compras de prueba no entran. `faltan` son archivos que ya no existen en ningún sitio. */
export async function exportar(almacen: Almacen, alAvanzar: (hechos: number, total: number) => void = () => {}): Promise<{ zip: Blob; compras: number; faltan: number }> {
  const compras = (await almacen.compras()).filter((c) => !c.prueba);
  const ids = [...new Set(compras.flatMap(idsDeArchivos))];
  const z = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  const archivos: Ficha[] = [];
  let faltan = 0;
  for (const [i, id] of ids.entries()) {
    alAvanzar(i, ids.length);
    const a = await almacen.archivo(id);
    if (!a) {
      faltan++;
      continue;
    }
    const extension = a.tipo === 'application/pdf' ? 'pdf' : (a.tipo.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin');
    const ruta = `archivos/${id}.${extension}`;
    await z.add(ruta, new Uint8ArrayReader(new Uint8Array(a.bytes)));
    archivos.push({ id, nombre: a.nombre, tipo: a.tipo, creado: a.creado, ruta });
  }
  await z.add('datos.json', new TextReader(JSON.stringify({ app: 'archivo-compras', formato: FORMATO, creada: new Date().toISOString(), compras, archivos, aprendido: await almacen.aprendido() }, null, 1)));
  return { zip: await z.close(), compras: compras.length, faltan };
}

export interface CopiaAbierta {
  nuevas: Compra[];
  /** Ya están en la app, pero con otros datos. */
  distintas: Compra[];
  iguales: number;
  /** Mete las nuevas y, si se pide, cambia las distintas por las de la copia. No borra ninguna. */
  importar(cambiarDistintas: boolean, alAvanzar?: (hechas: number, total: number) => void): Promise<{ metidas: number; faltan: number }>;
}

export async function abrirCopia(almacen: Almacen, zip: Blob): Promise<CopiaAbierta> {
  const entradas = new Map<string, FileEntry>();
  let datos: any;
  try {
    for (const e of await new ZipReader(new BlobReader(zip)).getEntries()) if (!e.directory) entradas.set(e.filename, e);
    datos = JSON.parse(await entradas.get('datos.json')!.getData(new TextWriter()));
  } catch {
    throw new CopiaNoValida('Este archivo no es una copia de la app o está dañado.');
  }
  if (datos?.app !== 'archivo-compras' || !Array.isArray(datos.compras) || !Array.isArray(datos.archivos)) throw new CopiaNoValida('Este archivo no es una copia de la app.');
  if (datos.formato > FORMATO) throw new CopiaNoValida('Esta copia es de una versión más nueva. Actualiza la app.');
  const compras = (datos.compras as unknown[]).map(leerCompra);
  if (compras.some((c) => !c)) throw new CopiaNoValida('Hay compras de esta copia que no se pueden leer. No se ha importado nada.');
  const fichas = new Map<string, Ficha>((datos.archivos as Ficha[]).filter((f) => esId(f?.id) && TIPOS_ARCHIVO.includes(f.tipo)).map((f) => [f.id, f]));

  const actuales = new Map((await almacen.compras()).map((c) => [c.id, c]));
  const leidas = compras as Compra[];
  const nuevas = leidas.filter((c) => !actuales.has(c.id));
  const distintas = leidas.filter((c) => actuales.has(c.id) && !mismoContenido(c, actuales.get(c.id)!));
  return {
    nuevas,
    distintas,
    iguales: leidas.length - nuevas.length - distintas.length,
    async importar(cambiarDistintas, alAvanzar = () => {}) {
      const lista = cambiarDistintas ? [...nuevas, ...distintas] : nuevas;
      let faltan = 0;
      // Las copias antiguas no lo traen.
      const aprendido = leerAprendido(datos.aprendido);
      if (aprendido && Object.keys(aprendido).length) await almacen.aprender(aprendido);
      for (const [i, c] of lista.entries()) {
        alAvanzar(i, lista.length);
        const archivos: Archivo[] = [];
        for (const id of idsDeArchivos(c)) {
          const f = fichas.get(id);
          const e = f && entradas.get(f.ruta);
          if (!e) faltan++;
          // Comprueba también que el contenido no esté dañado.
          else archivos.push({ id, nombre: String(f.nombre ?? ''), tipo: f.tipo, creado: String(f.creado ?? ''), bytes: (await e.getData(new Uint8ArrayWriter(), { checkSignature: true })).buffer as ArrayBuffer });
        }
        const actual = (await almacen.compras()).find((x) => x.id === c.id);
        await almacen.guardar({ ...c, prueba: false, rev: actual?.rev ?? 0 }, archivos);
      }
      return { metidas: lista.length, faltan };
    },
  };
}
