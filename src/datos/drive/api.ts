/** Las llamadas a la API de Google Drive. No sabe nada de compras. */

const API = 'https://www.googleapis.com/drive/v3';
const SUBIR = 'https://www.googleapis.com/upload/drive/v3';
const CAMPOS = 'id,appProperties,trashed,modifiedTime,sha256Checksum,size';
/** Google recomienda subir por partes lo que pase de 5 MB. */
const LIMITE_SIMPLE = 5_000_000;
export const TIPO_CARPETA = 'application/vnd.google-apps.folder';

export class SinConexion extends Error {}
export class SesionCaducada extends Error {}
export class ErrorDrive extends Error {
  constructor(readonly estado: number, readonly motivo: string) {
    super(`Google Drive ha respondido ${estado} ${motivo}`.trim());
  }
}

export interface ArchivoDrive {
  id: string;
  appProperties?: Record<string, string>;
  trashed?: boolean;
  modifiedTime?: string;
  sha256Checksum?: string;
  size?: string;
}

interface Metadatos {
  name?: string;
  mimeType?: string;
  parents?: string[];
  trashed?: boolean;
  appProperties?: Record<string, string>;
}

export type Drive = ReturnType<typeof abrirDrive>;

export function abrirDrive(token: () => string | null, opciones: { pedir?: typeof fetch; espera?: number } = {}) {
  const { espera = 800 } = opciones;
  const pedir: typeof fetch = opciones.pedir ?? ((u, o) => fetch(u, o));

  /** Repite lo que falla de forma pasajera: demasiadas peticiones o un fallo de Google. */
  async function llamar(url: string, o: RequestInit = {}, intentos = 3): Promise<Response> {
    const t = token();
    if (!t) throw new SesionCaducada();
    let r: Response;
    try {
      r = await pedir(url, { ...o, headers: { ...(o.headers as Record<string, string>), Authorization: `Bearer ${t}` } });
    } catch {
      throw new SinConexion();
    }
    if (r.ok) return r;
    if (r.status === 401) throw new SesionCaducada();
    const cuerpo = await r.json().catch(() => null);
    const motivo: string = cuerpo?.error?.errors?.[0]?.reason ?? cuerpo?.error?.status ?? '';
    const pasajero = r.status === 429 || r.status >= 500 || /rateLimitExceeded/i.test(motivo);
    if (pasajero && intentos > 1) {
      await new Promise((f) => setTimeout(f, espera * 2 ** (3 - intentos) * (1 + Math.random() / 2)));
      return llamar(url, o, intentos - 1);
    }
    throw new ErrorDrive(r.status, motivo);
  }
  const json = async <T>(url: string, o?: RequestInit): Promise<T> => (await llamar(url, o)).json();
  const comoJson = (metodo: string, x: unknown): RequestInit => ({ method: metodo, headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(x) });

  async function subir(metodo: 'POST' | 'PATCH', ruta: string, meta: Metadatos & { id?: string }, tipo: string, bytes: ArrayBuffer): Promise<ArchivoDrive> {
    if (bytes.byteLength > LIMITE_SIMPLE) {
      const url = `${SUBIR}/${ruta}?uploadType=resumable&fields=${CAMPOS}`;
      const o = comoJson(metodo, meta);
      const r = await llamar(url, { ...o, headers: { ...(o.headers as Record<string, string>), 'X-Upload-Content-Type': tipo } });
      const destino = r.headers.get('Location') ?? `${url}&upload_id=${r.headers.get('X-GUploader-UploadID')}`;
      return json(destino, { method: 'PUT', headers: { 'Content-Type': tipo }, body: bytes });
    }
    const corte = `corte-${crypto.randomUUID()}`;
    const e = new TextEncoder();
    const antes = e.encode(`--${corte}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${corte}\r\nContent-Type: ${tipo}\r\n\r\n`);
    const despues = e.encode(`\r\n--${corte}--`);
    const cuerpo = new Uint8Array(antes.length + bytes.byteLength + despues.length);
    cuerpo.set(antes);
    cuerpo.set(new Uint8Array(bytes), antes.length);
    cuerpo.set(despues, antes.length + bytes.byteLength);
    return json(`${SUBIR}/${ruta}?uploadType=multipart&fields=${CAMPOS}`, { method: metodo, headers: { 'Content-Type': `multipart/related; boundary=${corte}` }, body: cuerpo });
  }

  const drive = {
    async usuario(): Promise<{ id: string; correo: string }> {
      const { user } = await json<{ user: { permissionId: string; emailAddress?: string } }>(`${API}/about?fields=user(permissionId,emailAddress)`);
      return { id: user.permissionId, correo: user.emailAddress ?? '' };
    },
    /** Archivos de la app con esa etiqueta, sin contar los de la papelera. */
    async listar(clase: string): Promise<ArchivoDrive[]> {
      const q = `appProperties has { key='clase' and value='${clase}' } and trashed = false`;
      const todos: ArchivoDrive[] = [];
      let pagina = '';
      do {
        const p = new URLSearchParams({ q, fields: 'nextPageToken,incompleteSearch,files(id,appProperties,modifiedTime)', pageSize: '1000', ...(pagina && { pageToken: pagina }) });
        const r = await json<{ files: ArchivoDrive[]; nextPageToken?: string }>(`${API}/files?${p}`);
        todos.push(...r.files);
        pagina = r.nextPageToken ?? '';
      } while (pagina);
      return todos;
    },
    /** Pide un id antes de subir. Si se corta la conexión, repetir la subida no crea un duplicado. */
    async nuevoId(): Promise<string> {
      return (await json<{ ids: string[] }>(`${API}/files/generateIds?count=1`)).ids[0];
    },
    /** Null si no existe o la app no puede verlo. */
    async mirar(id: string): Promise<ArchivoDrive | null> {
      try {
        return await json(`${API}/files/${id}?fields=${CAMPOS}`);
      } catch (e) {
        if (e instanceof ErrorDrive && e.estado === 404) return null;
        throw e;
      }
    },
    crearCarpeta: (name: string, clase: string) => json<ArchivoDrive>(`${API}/files?fields=${CAMPOS}`, comoJson('POST', { name, mimeType: TIPO_CARPETA, appProperties: { clase } })),
    /** Si ya se había creado en un intento anterior, devuelve ese. */
    async crear(id: string, meta: Metadatos, tipo: string, bytes: ArrayBuffer): Promise<ArchivoDrive> {
      try {
        return await subir('POST', 'files', { ...meta, id, mimeType: tipo }, tipo, bytes);
      } catch (e) {
        if (e instanceof ErrorDrive && e.estado === 409) {
          const ya = await drive.mirar(id);
          if (ya) return ya;
        }
        throw e;
      }
    },
    cambiar: (id: string, meta: Metadatos, tipo: string, bytes: ArrayBuffer) => subir('PATCH', `files/${id}`, meta, tipo, bytes),
    /** Mete en la papelera o saca de ella. False si ya no existe. */
    async papelera(id: string, dentro: boolean): Promise<boolean> {
      try {
        await llamar(`${API}/files/${id}?fields=id`, comoJson('PATCH', { trashed: dentro }));
        return true;
      } catch (e) {
        if (e instanceof ErrorDrive && e.estado === 404) return false;
        throw e;
      }
    },
    async bajar(id: string): Promise<ArrayBuffer> {
      const r = await llamar(`${API}/files/${id}?alt=media`);
      try {
        return await r.arrayBuffer();
      } catch {
        throw new SinConexion();
      }
    },
  };
  return drive;
}
