/**
 * Un Google Drive de mentira para las pruebas. Copia lo que la app usa de la API v3:
 * ids pedidos antes, 409 si se repite, papelera, etiquetas y listas por páginas.
 */
import { createHash, randomUUID } from 'node:crypto';

export interface Guardado {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  appProperties: Record<string, string>;
  trashed: boolean;
  modifiedTime: string;
  bytes: Buffer | null;
}
export interface Respuesta { estado: number; cabeceras: Record<string, string>; cuerpo: Buffer }

const TOKEN = 'permiso-de-prueba';

export function driveFalso() {
  const archivos = new Map<string, Guardado>();
  const subidas = new Map<string, { meta: any; id: string | null }>();
  let reloj = Date.parse('2026-01-01T00:00:00Z');
  const drive = {
    TOKEN,
    archivos,
    usuario: { permissionId: 'u1', emailAddress: 'prueba@example.com' },
    /** Peticiones recibidas, como «PATCH /drive/v3/files/x». */
    peticiones: [] as string[],
    /** Para provocar fallos. Se llama antes de atender cada petición. */
    alPedir: (_peticion: string): Respuesta | void => {},
    /** Si devuelve true, la petición se atiende pero la respuesta se pierde. */
    perder: (_peticion: string): boolean => false,
    de: (clase: string) => [...archivos.values()].filter((f) => f.appProperties.clase === clase),
    json: (compra: string) => JSON.parse(drive.de('compra').find((f) => f.appProperties.compra === compra)!.bytes!.toString()),
    fallo: (estado: number, reason = '') => json(estado, { error: { code: estado, errors: [{ reason }] } }),
    atender,
    /** Sustituye a `fetch`. */
    fetch: (async (u: string, o: RequestInit = {}) => {
      const cuerpo = o.body == null ? Buffer.alloc(0) : typeof o.body === 'string' ? Buffer.from(o.body) : Buffer.from(o.body as Uint8Array<ArrayBuffer>);
      const r = atender(o.method ?? 'GET', u, o.headers as Record<string, string>, cuerpo);
      if (!r) throw new TypeError('Failed to fetch');
      return new Response(new Uint8Array(r.cuerpo), { status: r.estado, headers: r.cabeceras });
    }) as unknown as typeof fetch,
  };
  return drive;

  function json(estado: number, x: unknown): Respuesta {
    return { estado, cabeceras: { 'content-type': 'application/json' }, cuerpo: Buffer.from(JSON.stringify(x)) };
  }
  function enPapelera(f: Guardado): boolean {
    return f.trashed || f.parents.some((p) => archivos.get(p) && enPapelera(archivos.get(p)!));
  }
  function ficha(f: Guardado) {
    const { bytes, ...x } = f;
    return json(200, { ...x, trashed: enPapelera(f), ...(bytes && { size: String(bytes.length), sha256Checksum: createHash('sha256').update(bytes).digest('hex') }) });
  }
  function meter(id: string | null, meta: any, bytes: Buffer | null): Respuesta {
    const modifiedTime = new Date((reloj += 1000)).toISOString();
    const antes = id ? archivos.get(id) : undefined;
    if (id && !antes) return drive.fallo(404, 'notFound');
    if (!id && meta.id && archivos.has(meta.id)) return drive.fallo(409, 'fileIdInUse');
    const f: Guardado = antes
      ? { ...antes, ...meta, id: antes.id, appProperties: { ...antes.appProperties, ...meta.appProperties }, bytes: bytes ?? antes.bytes, modifiedTime }
      : { name: '', mimeType: '', parents: [], trashed: false, appProperties: {}, ...meta, id: meta.id ?? randomUUID(), bytes, modifiedTime };
    archivos.set(f.id, f);
    return ficha(f);
  }
  /** Null: la conexión se corta. */
  function atender(metodo: string, direccion: string, cabeceras: Record<string, string>, cuerpo: Buffer): Respuesta | null {
    const u = new URL(direccion);
    const peticion = `${metodo} ${u.pathname}`;
    drive.peticiones.push(peticion);
    const c = Object.fromEntries(Object.entries(cabeceras).map(([k, v]) => [k.toLowerCase(), v]));
    const forzada = drive.alPedir(peticion);
    if (forzada) return forzada;
    const r = c.authorization === `Bearer ${TOKEN}` ? responder(metodo, u, c, cuerpo) : drive.fallo(401, 'authError');
    return drive.perder(peticion) ? null : r;
  }
  function responder(metodo: string, u: URL, c: Record<string, string>, cuerpo: Buffer): Respuesta {
    const q = u.searchParams;
    if (u.pathname === '/drive/v3/about') return json(200, { user: drive.usuario });
    if (u.pathname === '/drive/v3/files/generateIds') return json(200, { ids: [randomUUID()] });
    const subir = u.pathname.startsWith('/upload/');
    const id = u.pathname.match(/\/files\/([^/]+)$/)?.[1] ?? null;
    if (subir && q.has('upload_id')) {
      const s = subidas.get(q.get('upload_id')!)!;
      return meter(s.id, s.meta, cuerpo);
    }
    if (subir && q.get('uploadType') === 'resumable') {
      const k = randomUUID();
      subidas.set(k, { meta: JSON.parse(cuerpo.toString()), id });
      return { estado: 200, cabeceras: { location: `https://www.googleapis.com${u.pathname}?upload_id=${k}` }, cuerpo: Buffer.alloc(0) };
    }
    if (subir) {
      const corte = c['content-type'].match(/boundary=(.+)$/)![1];
      const trozos: Buffer[] = [];
      let desde = cuerpo.indexOf(`--${corte}\r\n`);
      while (desde >= 0) {
        const inicio = cuerpo.indexOf('\r\n\r\n', desde) + 4;
        const fin = cuerpo.indexOf(`\r\n--${corte}`, inicio);
        trozos.push(cuerpo.subarray(inicio, fin));
        desde = cuerpo.indexOf(`--${corte}\r\n`, fin);
      }
      return meter(id, JSON.parse(trozos[0].toString()), Buffer.from(trozos[1]));
    }
    if (metodo === 'POST') return meter(null, JSON.parse(cuerpo.toString()), null);
    if (!id) {
      const [, clave, valor] = q.get('q')!.match(/key='(\w+)' and value='(\w+)'/)!;
      const todos = [...archivos.values()].filter((f) => f.appProperties[clave] === valor && !enPapelera(f));
      const n = Number(q.get('pageToken') ?? 0);
      const files = todos.slice(n, n + 2).map((f) => ({ id: f.id, appProperties: f.appProperties, modifiedTime: f.modifiedTime }));
      return json(200, { files, ...(n + 2 < todos.length && { nextPageToken: String(n + 2) }) });
    }
    const f = archivos.get(id);
    if (!f) return drive.fallo(404, 'notFound');
    if (metodo === 'PATCH') return meter(id, JSON.parse(cuerpo.toString()), null);
    if (q.get('alt') === 'media') return { estado: 200, cabeceras: { 'content-type': f.mimeType }, cuerpo: f.bytes! };
    return ficha(f);
  }
}
