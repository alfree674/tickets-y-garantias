/**
 * Una pasada de sincronización: baja lo que ha cambiado en Drive y sube lo que falta.
 *
 * Cada compra es un JSON en Drive con una marca que cambia en cada subida. Si la marca
 * de Drive no es la última que conocemos, alguien la cambió en otro dispositivo.
 * Se puede cortar en cualquier punto y repetir: lo ya subido se reconoce.
 */
import type { AlmacenLocal, Remoto, Sinc } from '../almacen';
import { DOCS, idsDeArchivos, type Archivo, type Compra } from '../modelo';
import { iguales, leerAprendido, type Aprendido } from '../aprendido';
import { ErrorDrive, type ArchivoDrive, type Drive } from './api';
import { FORMATO, FormatoNuevo, leerSobre, type Sobre } from './sobre';

export const NOMBRE_CARPETA = 'Archivo de compras y garantías';

/** Súbelo si cambias la forma del archivo de lo aprendido. */
const FORMATO_APRENDIDO = 1;

export interface Resumen {
  /** Compras que han cambiado en este dispositivo. */
  cambios: number;
  /** Se borraron aquí, pero en otro dispositivo se habían cambiado: se conservan. */
  recuperadas: number;
  /** JSON de Drive que esta versión de la app no entiende. */
  ilegibles: number;
  /** Hay compras guardadas con una versión más nueva de la app. */
  versionNueva: boolean;
  /** Fotos que no han llegado enteras o que ya no están en el dispositivo. */
  sinSubir: number;
}

type Mini = (a: Archivo, uso: 'documento' | 'producto') => Promise<string | null>;

export async function sincronizar(local: AlmacenLocal, drive: Drive, hacerMini: Mini, alCambiar: () => void = () => {}): Promise<Resumen> {
  const r: Resumen = { cambios: 0, recuperadas: 0, ilegibles: 0, versionNueva: false, sinSubir: 0 };
  let fallo: ErrorDrive | null = null;
  const intocables = new Set<string>();
  const carpeta = await buscarCarpeta(local, drive);

  /** Mira si Drive tiene algo nuevo de esta compra. Devuelve false si no hay que subirla. */
  async function atender(remota: ArchivoDrive, s: Sinc | undefined): Promise<boolean> {
    const marca = remota.appProperties?.marca ?? '';
    if (s?.marca === marca) return true;
    if (s?.enviando?.marca === marca) {
      // La subida llegó, aunque aquí no nos enteráramos.
      await local.confirmarEnvio(s.id, marca);
      return true;
    }
    if (s?.conflicto?.marca === marca) return false;
    let sobre: Sobre | null = null;
    try {
      sobre = leerSobre(new TextDecoder().decode(await drive.bajar(remota.id)));
    } catch (e) {
      if (!(e instanceof FormatoNuevo)) throw e;
      r.versionNueva = true;
    }
    if (!sobre || sobre.id !== remota.appProperties?.compra) {
      r.ilegibles++;
      if (remota.appProperties?.compra) intocables.add(remota.appProperties.compra);
      return false;
    }
    const que = await local.aplicarRemota(remota.id, marca, sobre);
    if (que === 'recuperada') r.recuperadas++;
    if (que !== 'igual') {
      r.cambios++;
      alCambiar();
    }
    return false;
  }

  // 1. Lo que hay en Drive.
  const enDrive = new Map<string, ArchivoDrive>();
  for (const f of await drive.listar('compra')) {
    const id = f.appProperties?.compra;
    if (!id) continue;
    // Si hubiera dos de la misma compra, todos los dispositivos eligen la misma.
    const otra = enDrive.get(id);
    if (!otra || `${f.modifiedTime}${f.id}` > `${otra.modifiedTime}${otra.id}`) enDrive.set(id, f);
  }
  const sincs = new Map((await local.sincs()).map((s) => [s.id, s]));
  for (const [id, f] of enDrive) await atender(f, sincs.get(id));

  // 2. Lo que conocíamos y no sale en la lista. No significa que se haya borrado desde la app.
  for (const s of sincs.values()) {
    if (enDrive.has(s.id) || !s.drive || s.borrada) continue;
    const f = await drive.mirar(s.drive);
    if (!f || (f.trashed && !(await drive.papelera(s.drive, false)))) await local.perdida(s.id);
    else await atender(f, s);
  }

  // 3. Lo que falta por subir.
  for (const { id, pendiente } of await local.sincs()) {
    if (!pendiente || intocables.has(id)) continue;
    try {
      if (await subirCompra(id)) alCambiar();
    } catch (e) {
      // Un fallo con una compra no impide subir las demás, salvo que no quede espacio.
      if (!(e instanceof ErrorDrive) || e.motivo === 'storageQuotaExceeded') throw e;
      fallo ??= e;
    }
  }

  // 4. Fotos que ya no usa ninguna compra. En Drive se quedan 30 días en la papelera.
  for (const id of await local.basura()) {
    await drive.papelera(id, true);
    await local.tirada(id);
  }
  await sincronizarAprendido(local, drive, carpeta);
  if (fallo) throw fallo;
  return r;

  async function subirCompra(id: string): Promise<boolean> {
    const e = await local.envio(id);
    if (!e) return false;
    const { sinc: s, compra } = e;
    const remotos = new Map(e.remotos.map((x) => [x.id, x]));
    if (compra) {
      const nombres = nombresDeArchivos(compra);
      for (const a of idsDeArchivos(compra)) {
        const x = await asegurarArchivo(compra, a, nombres.get(a)!, remotos.get(a));
        if (x?.subido) remotos.set(a, x);
        else r.sinSubir++;
      }
    }
    // Las fotos pueden tardar: se vuelve a mirar por si otro dispositivo la ha cambiado entretanto.
    if (s.drive) {
      const f = await drive.mirar(s.drive);
      if (f && f.appProperties?.marca !== s.marca) return (await atender(f, s)) ? subirCompra(id) : true;
    }
    const usados = new Set(compra ? idsDeArchivos(compra) : []);
    const sobre: Sobre = {
      formato: FORMATO,
      id,
      borrada: compra ? null : s.borrada,
      compra,
      archivos: Object.fromEntries([...remotos.values()].filter((x) => x.subido && usados.has(x.id)).map(({ id: k, drive: d, tipo, nombre, creado, mini }) => [k, { drive: d, tipo, nombre, creado, mini }])),
    };
    const marca = crypto.randomUUID();
    const destino = s.drive ?? (await drive.nuevoId());
    await local.empezarEnvio(id, destino, marca, compra?.rev ?? 0);
    const bytes = new TextEncoder().encode(JSON.stringify(sobre)).buffer as ArrayBuffer;
    const meta = { name: compra ? `${titulo(compra)}.json` : `Borrada ${id}.json`, appProperties: { clase: 'compra', compra: id, marca } };
    // `marca` sin valor: se empezó a crear, pero no se sabe si llegó.
    const f = s.marca
      ? await drive.cambiar(destino, meta, 'application/json', bytes)
      : await drive.crear(destino, { ...meta, parents: [carpeta] }, 'application/json', bytes);
    // Al crear puede volver una versión anterior que sí llegó. Se resuelve en la siguiente pasada.
    if (f.appProperties?.marca === marca) await local.confirmarEnvio(id, marca);
    return true;
  }

  /** Sube el archivo si hace falta y comprueba que ha llegado entero. */
  async function asegurarArchivo(c: Compra, id: string, nombre: string, x: Remoto | undefined): Promise<Remoto | null> {
    const a = await local.archivo(id);
    if (x?.subido && x.revisar) {
      const sigue = await drive.papelera(x.drive, false);
      x = { ...x, revisar: false, subido: sigue || !a, drive: sigue || !a ? x.drive : await drive.nuevoId() };
      await local.apuntarRemoto(x);
    }
    if (x?.subido) return x;
    if (!a) return null;
    x ??= {
      id,
      compra: c.id,
      drive: await drive.nuevoId(),
      subido: false,
      tipo: a.tipo,
      nombre: a.nombre,
      creado: a.creado,
      mini: await hacerMini(a, c.productos.some((p) => p.foto === id) ? 'producto' : 'documento'),
    };
    await local.apuntarRemoto(x);
    const extension = a.tipo === 'application/pdf' ? 'pdf' : (a.tipo.split('/')[1]?.replace('jpeg', 'jpg') ?? 'bin');
    const f = await drive.crear(x.drive, { name: `${nombre}.${extension}`, parents: [carpeta], appProperties: { clase: 'archivo', compra: c.id } }, a.tipo, a.bytes);
    if (!(await llegoEntero(a, f))) {
      // Otro intento en la siguiente pasada, con un id nuevo.
      await drive.papelera(x.drive, true);
      await local.apuntarRemoto({ ...x, drive: await drive.nuevoId() });
      return null;
    }
    x = { ...x, subido: true };
    await local.apuntarRemoto(x);
    return x;
  }
}

/**
 * Lo aprendido va en un solo archivo, aparte de las compras. Aquí no hay conflictos que preguntar:
 * se junta lo de todos los dispositivos y en cada nombre gana lo último.
 */
async function sincronizarAprendido(local: AlmacenLocal, drive: Drive, carpeta: string, intentos = 3): Promise<void> {
  /** Marca de cada archivo de Drive la última vez que se juntó. */
  let vistos = (await local.leerVario<Record<string, string>>('aprendido-drive')) ?? {};
  const enDrive = (await drive.listar('aprendido')).sort((a, b) => (a.id < b.id ? -1 : 1));
  const propio = await local.aprendido();
  if (!enDrive.length && !Object.keys(propio).length) return;
  const marcaDe = (f: ArchivoDrive) => f.appProperties?.marca ?? '';
  const nuevos: [ArchivoDrive, Aprendido][] = [];
  for (const f of enDrive) {
    if (vistos[f.id] === marcaDe(f)) continue;
    let suyo: Aprendido | null = null;
    try {
      const x = JSON.parse(new TextDecoder().decode(await drive.bajar(f.id)));
      if (x?.formato === FORMATO_APRENDIDO) suyo = leerAprendido(x.aprendido);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
    // Lo que no se entiende se deja como está y se escribe en otro.
    if (suyo) nuevos.push([f, suyo]);
  }
  for (const [, suyo] of nuevos) await local.aprender(suyo);
  const todo = await local.aprendido();
  const legibles = enDrive.filter((f) => vistos[f.id] === marcaDe(f) || nuevos.some(([x]) => x === f));
  const [destino, ...sobran] = legibles;
  const subido = destino && (nuevos.find(([f]) => f === destino)?.[1] ?? (await local.leerVario<Aprendido>('aprendido-subido')));
  let marca = destino ? marcaDe(destino) : '';
  let id = destino?.id;
  if (!subido || !iguales(subido, todo)) {
    // Si otro dispositivo lo acaba de cambiar, se vuelve a juntar en lugar de pisarlo.
    if (destino && marcaDe((await drive.mirar(destino.id)) ?? destino) !== marca) {
      if (intentos > 1) return sincronizarAprendido(local, drive, carpeta, intentos - 1);
      throw new ErrorDrive(409, 'aprendido');
    }
    marca = crypto.randomUUID();
    id ??= await drive.nuevoId();
    const bytes = new TextEncoder().encode(JSON.stringify({ formato: FORMATO_APRENDIDO, aprendido: todo }, null, 1)).buffer as ArrayBuffer;
    const meta = { name: 'Correcciones de la lectura.json', appProperties: { clase: 'aprendido', marca } };
    if (destino) await drive.cambiar(id, meta, 'application/json', bytes);
    else await drive.crear(id, { ...meta, parents: [carpeta] }, 'application/json', bytes);
  }
  vistos = { [id!]: marca };
  await local.guardarVario('aprendido-subido', todo);
  await local.guardarVario('aprendido-drive', vistos);
  // Dos dispositivos lo crearon a la vez: ya está todo en uno.
  for (const f of sobran) await drive.papelera(f.id, true);
}

async function llegoEntero(a: Archivo, f: ArchivoDrive): Promise<boolean> {
  if (!f.sha256Checksum) return Number(f.size) === a.bytes.byteLength;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', a.bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('') === f.sha256Checksum;
}

async function buscarCarpeta(local: AlmacenLocal, drive: Drive): Promise<string> {
  const conocida = await local.leerVario<string>('carpeta');
  if (conocida) {
    const f = await drive.mirar(conocida);
    if (f?.trashed) await drive.papelera(conocida, false);
    if (f) return conocida;
  }
  const [ya] = (await drive.listar('carpeta')).sort((a, b) => (a.id < b.id ? -1 : 1));
  const { id } = ya ?? (await drive.crearCarpeta(NOMBRE_CARPETA, 'carpeta'));
  await local.guardarVario('carpeta', id);
  return id;
}

const titulo = (c: Compra) => `${c.fecha} ${c.tienda}`.slice(0, 80);

/** Nombres que se entiendan al abrir la carpeta de Drive sin la app. */
function nombresDeArchivos(c: Compra): Map<string, string> {
  const n = new Map<string, string>();
  const meter = (ids: string[], que: string) => ids.forEach((id, i) => n.set(id, `${titulo(c)}, ${que}${ids.length > 1 ? ` ${i + 1}` : ''}`));
  meter(c.ticket, 'ticket');
  meter(c.condiciones.capturas, 'condiciones');
  for (const p of c.productos) {
    const nombre = p.nombre.slice(0, 60);
    if (p.foto) meter([p.foto], `${nombre}, foto`);
    for (const d of DOCS) if (d.tipo !== 'ticket') meter(p.docs[d.tipo], `${nombre}, ${d.nombre.toLowerCase()}`);
    for (const i of p.incidencias) meter(i.archivos, `${nombre}, reclamación ${i.visto}`);
  }
  return n;
}

