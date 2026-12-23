import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { Almacen } from '../datos/almacen';
import type { Archivo, Compra } from '../datos/modelo';
import type { Fecha } from '../reglas/fechas';

export interface Contexto {
  almacen: Almacen;
  compras: Compra[];
  hoy: Fecha;
  recargar(): Promise<void>;
  /** Guarda y actualiza la lista. Si falla, muestra el motivo y devuelve null. */
  guardar(c: Compra, nuevos?: Archivo[]): Promise<Compra | null>;
  avisar(texto: string): void;
}

export const Ctx = createContext<Contexto>(null!);
export const useApp = () => useContext(Ctx);

/** Dirección temporal para ver un archivo guardado (o uno recién elegido). */
export function useArchivo(id: string | null, nuevos?: Map<string, Archivo>): { url: string; tipo: string; nombre: string } | null {
  const { almacen } = useApp();
  const [dato, setDato] = useState<{ id: string; url: string; tipo: string; nombre: string } | null>(null);
  useEffect(() => {
    if (!id) return setDato(null);
    let url = '';
    let vivo = true;
    (async () => {
      const a = nuevos?.get(id) ?? (await almacen.archivo(id).catch(() => undefined));
      if (!a || !vivo) return;
      url = URL.createObjectURL(new Blob([a.bytes], { type: a.tipo }));
      setDato({ id, url, tipo: a.tipo, nombre: a.nombre });
    })();
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return dato && dato.id === id ? dato : null;
}

export const ir = (ruta: string) => {
  location.hash = ruta;
};

/** Vuelve atrás si se llegó desde dentro de la app; si no, va a `ruta`. */
export function volver(ruta = '/') {
  if (history.state?.dentro) history.back();
  else location.replace('#' + ruta);
}
