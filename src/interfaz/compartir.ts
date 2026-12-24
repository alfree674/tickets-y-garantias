/** Sacar archivos de la app: menú de compartir del móvil o descarga. */
export function descargar(archivo: File) {
  const url = URL.createObjectURL(archivo);
  Object.assign(document.createElement('a'), { href: url, download: archivo.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const sePuedeCompartir = (files: File[]) => matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files });

/** Devuelve false si el dispositivo no ha podido. Cancelar cuenta como hecho. */
export async function compartir(datos: ShareData): Promise<boolean> {
  try {
    await navigator.share(datos);
    return true;
  } catch (e) {
    return e instanceof DOMException && e.name === 'AbortError';
  }
}
