/**
 * Entrar con Google. Es el único archivo que sabe cómo se consigue el permiso.
 *
 * La app no tiene servidor ni puede guardar una clave secreta, así que recibe un
 * permiso de una hora y lo renueva yendo a Google y volviendo. Se hace en la misma
 * ventana porque las emergentes suelen fallar con la app instalada en el móvil.
 */
import configuracion from '../../configuracion.json';

const PERMISO = 'https://www.googleapis.com/auth/drive.file';
const CLAVE_PERMISO = 'google-permiso';
const CLAVE_IDA = 'google-ida';
const CLAVE_FALLO = 'google-fallo';
const MINUTO = 60_000;

// `VITE_ID_CLIENTE` solo lo usan las pruebas.
const ID: string = import.meta.env.VITE_ID_CLIENTE || configuracion.idClienteGoogle;
export const configurado = ID !== '';

interface Ida { estado: string; ruta: string; silenciosa: boolean; hora: number }

const leer = <T>(almacen: Storage, clave: string): T | null => {
  try {
    return JSON.parse(almacen.getItem(clave) ?? 'null');
  } catch {
    return null;
  }
};

/** El permiso vigente, o null si no hay o está a punto de caducar. */
export function permiso(): string | null {
  const p = leer<{ valor: string; caduca: number }>(sessionStorage, CLAVE_PERMISO);
  return p && p.caduca > Date.now() + MINUTO ? p.valor : null;
}

export const olvidarPermiso = () => sessionStorage.removeItem(CLAVE_PERMISO);

/** Dirección de la app. Tiene que estar igual en Google Cloud, como URI de redireccionamiento. */
export const direccion = () => new URL('.', location.href.split(/[?#]/)[0]).href;

/** Va a Google y vuelve. Con `silenciosa`, Google no enseña nada: si hace falta algo del usuario, vuelve con un error. */
export function entrar(correo: string | null, silenciosa = false): void {
  const ida: Ida = { estado: crypto.randomUUID(), ruta: location.hash, silenciosa, hora: Date.now() };
  localStorage.setItem(CLAVE_IDA, JSON.stringify(ida));
  const p = new URLSearchParams({
    client_id: ID,
    redirect_uri: direccion(),
    response_type: 'token',
    scope: PERMISO,
    state: ida.estado,
    ...(correo && { login_hint: correo }),
    ...(silenciosa ? { prompt: 'none' } : !correo && { prompt: 'select_account' }),
  });
  const destino = `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  if (silenciosa) location.replace(destino);
  else location.assign(destino);
}

export type Vuelta = { bien: true } | { bien: false; motivo: string };

/** Recoge lo que Google deja en la dirección al volver, y lo quita de ella. Null si no se viene de Google. */
export function recogerVuelta(): Vuelta | null {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('state') || !(p.has('access_token') || p.has('error'))) return null;
  const ida = leer<Ida>(localStorage, CLAVE_IDA);
  localStorage.removeItem(CLAVE_IDA);
  history.replaceState(null, '', location.pathname + location.search + (ida?.ruta.startsWith('#/') ? ida.ruta : '#/'));
  // Si no coincide, la respuesta no es de una petición nuestra.
  if (!ida || ida.estado !== p.get('state') || Date.now() - ida.hora > 60 * MINUTO) return { bien: false, motivo: 'No se ha podido comprobar la respuesta de Google. Inténtalo otra vez.' };
  if (p.has('error')) {
    if (ida.silenciosa) localStorage.setItem(CLAVE_FALLO, JSON.stringify(Date.now()));
    return { bien: false, motivo: ida.silenciosa ? '' : p.get('error') === 'access_denied' ? 'No has dado permiso para usar Google Drive.' : `Google no ha dejado entrar (${p.get('error')}).` };
  }
  if (!(p.get('scope') ?? '').split(' ').includes(PERMISO)) return { bien: false, motivo: 'Falta el permiso de Google Drive. Entra otra vez y deja marcada esa casilla.' };
  localStorage.removeItem(CLAVE_FALLO);
  sessionStorage.setItem(CLAVE_PERMISO, JSON.stringify({ valor: p.get('access_token'), caduca: Date.now() + Number(p.get('expires_in') || 3600) * 1000 }));
  return { bien: true };
}

/**
 * Al abrir la app, renueva el permiso sin molestar. Antes comprueba que hay conexión de verdad:
 * si no, el usuario acabaría en una página de error en vez de ver sus compras.
 */
export async function renovarAlAbrir(correo: string): Promise<boolean> {
  const libre = () => document.visibilityState === 'visible' && /^(#\/?)?$/.test(location.hash);
  const fallo = leer<number>(localStorage, CLAVE_FALLO) ?? 0;
  if (!configurado || permiso() || !libre() || Date.now() - fallo < 10 * MINUTO) return false;
  try {
    await fetch('https://www.googleapis.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(2500) });
  } catch {
    return false;
  }
  if (!libre()) return false;
  entrar(correo, true);
  return true;
}
