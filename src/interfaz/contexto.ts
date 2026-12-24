import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import type { Almacen } from '../datos/almacen';
import { SesionCaducada, SinConexion } from '../datos/drive/api';
import type { EstadoNube, Nube } from '../datos/drive/nube';
import type { Archivo, Compra } from '../datos/modelo';
import type { Vigilancia } from '../datos/vigilancia';
import type { Fecha } from '../reglas/fechas';

export interface Contexto {
  almacen: Almacen;
  nube: Nube;
  estado: EstadoNube;
  compras: Compra[];
  hoy: Fecha;
  /** Última comprobación automática de la ley. Null si no se ha podido descargar nunca. */
  vigilancia: Vigilancia | null;
  recargar(): Promise<void>;
  /** Guarda y actualiza la lista. Si falla, muestra el motivo y devuelve null. */
  guardar(c: Compra, nuevos?: Archivo[]): Promise<Compra | null>;
  avisar(texto: string): void;
}

export const Ctx = createContext<Contexto>(null!);
export const useApp = () => useContext(Ctx);

interface Vista { id: string; url: string; tipo: string; nombre: string }

/** Dirección temporal para ver un archivo entero (o uno recién elegido). Lo descarga si hace falta. */
export function useArchivo(id: string | null, nuevos?: Map<string, Archivo>): { vista: Vista | null; fallo: '' | 'sin-conexion' | 'sin-permiso' | 'perdido' | 'otro' } {
  const { almacen, estado } = useApp();
  const [vista, setVista] = useState<Vista | null>(null);
  const [fallo, setFallo] = useState<{ id: string; que: 'sin-conexion' | 'sin-permiso' | 'perdido' | 'otro' } | null>(null);
  // Si falló, lo vuelve a intentar cuando cambia la conexión o el permiso.
  const intento = fallo ? estado.fase : '';
  useEffect(() => {
    if (!id) return setVista(null);
    let url = '';
    let vivo = true;
    (async () => {
      try {
        const a = nuevos?.get(id) ?? (await almacen.archivo(id));
        if (!vivo) return;
        if (!a) return setFallo({ id, que: 'perdido' });
        url = URL.createObjectURL(new Blob([a.bytes], { type: a.tipo }));
        setFallo(null);
        setVista({ id, url, tipo: a.tipo, nombre: a.nombre });
      } catch (e) {
        if (vivo) setFallo({ id, que: e instanceof SinConexion ? 'sin-conexion' : e instanceof SesionCaducada ? 'sin-permiso' : 'otro' });
      }
    })();
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, intento === 'trabajando' ? '' : intento]);
  return { vista: vista?.id === id ? vista : null, fallo: fallo?.id === id ? fallo.que : '' };
}

/** Imagen pequeña. Usa la miniatura si el archivo ya está en Drive, y si no el propio archivo. Nunca descarga. */
export function useMini(id: string | null, nuevos?: Map<string, Archivo>): { url: string | null; tipo: string } | null {
  const { almacen } = useApp();
  const [dato, setDato] = useState<{ id: string; url: string | null; tipo: string } | null>(null);
  useEffect(() => {
    if (!id) return setDato(null);
    let url = '';
    let vivo = true;
    (async () => {
      const nuevo = nuevos?.get(id);
      const mini = nuevo ? undefined : await almacen.mini(id).catch(() => undefined);
      if (mini) return vivo && setDato({ id, ...mini });
      const a = nuevo ?? (await almacen.archivo(id).catch(() => undefined));
      if (!a || !vivo) return;
      url = URL.createObjectURL(new Blob([a.bytes], { type: a.tipo }));
      setDato({ id, url, tipo: a.tipo });
    })();
    return () => {
      vivo = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return dato?.id === id ? dato : null;
}

export const ir = (ruta: string) => {
  location.hash = ruta;
};

/** Vuelve atrás si se llegó desde dentro de la app; si no, va a `ruta`. */
export function volver(ruta = '/') {
  if (history.state?.dentro) history.back();
  else location.replace('#' + ruta);
}
