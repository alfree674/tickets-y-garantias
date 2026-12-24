import { nuevoId, type Archivo } from './modelo';

/** Tamaño final de una foto. En tickets largos manda el lado corto, para que la letra se lea. */
export function medidas(ancho: number, alto: number, uso: 'documento' | 'producto'): { ancho: number; alto: number } {
  const largo = Math.max(ancho, alto);
  const corto = Math.min(ancho, alto);
  const escala = uso === 'producto' ? 1000 / largo : Math.max(2200 / largo, 1200 / corto);
  // iOS no deja lienzos de más de 16 millones de píxeles.
  const techo = Math.sqrt(16_000_000 / (ancho * alto));
  const e = Math.min(1, escala, techo);
  return { ancho: Math.round(ancho * e), alto: Math.round(alto * e) };
}

/**
 * Las últimas fotos elegidas, tal como las hizo la cámara. Solo están en memoria mientras la app sigue abierta:
 * con más detalle que la copia guardada, la letra pequeña del ticket se lee mejor.
 */
const originales = new Map<string, File>();
export const original = (id: string) => originales.get(id);

export class ArchivoNoValido extends Error {}

/** Prepara un archivo elegido: comprime las fotos (y les quita la ubicación) y deja los PDF como están. */
export async function prepararArchivo(f: File, uso: 'documento' | 'producto'): Promise<Archivo> {
  const base = { id: nuevoId(), nombre: f.name, creado: new Date().toISOString() };
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    if (uso === 'producto') throw new ArchivoNoValido('La foto del producto tiene que ser una imagen.');
    if (f.size > 25_000_000) throw new ArchivoNoValido(`«${f.name}» pasa de 25 MB. Prueba con un PDF más pequeño.`);
    return { ...base, tipo: 'application/pdf', bytes: await f.arrayBuffer() };
  }
  let mapa: ImageBitmap;
  try {
    mapa = await createImageBitmap(f, { imageOrientation: 'from-image' });
  } catch {
    throw new ArchivoNoValido(`No se puede abrir «${f.name}». Usa una foto JPG o PNG, o un PDF.`);
  }
  const { ancho, alto } = medidas(mapa.width, mapa.height, uso);
  const lienzo = document.createElement('canvas');
  lienzo.width = ancho;
  lienzo.height = alto;
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, ancho, alto);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mapa, 0, 0, ancho, alto);
  mapa.close();
  const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, 'image/jpeg', uso === 'documento' ? 0.82 : 0.78));
  lienzo.width = lienzo.height = 0;
  if (!blob) throw new ArchivoNoValido(`No se ha podido preparar «${f.name}».`);
  if (uso === 'documento') {
    originales.set(base.id, f);
    if (originales.size > 6) originales.delete(originales.keys().next().value!);
  }
  return { ...base, tipo: 'image/jpeg', bytes: await blob.arrayBuffer() };
}

/** Imagen pequeña para verla sin conexión. De los documentos largos se queda con la parte de arriba. */
export async function hacerMini(a: Archivo, uso: 'documento' | 'producto'): Promise<string | null> {
  if (!a.tipo.startsWith('image/')) return null;
  let mapa: ImageBitmap;
  try {
    mapa = await createImageBitmap(new Blob([a.bytes], { type: a.tipo }));
  } catch {
    return null;
  }
  const escala = Math.min(1, uso === 'producto' ? 520 / Math.max(mapa.width, mapa.height) : 280 / mapa.width);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(mapa.width * escala));
  lienzo.height = Math.max(1, Math.min(Math.round(mapa.height * escala), uso === 'producto' ? 520 : 400));
  const ctx = lienzo.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mapa, 0, 0, mapa.width * escala, mapa.height * escala);
  mapa.close();
  return lienzo.toDataURL('image/jpeg', 0.7);
}
