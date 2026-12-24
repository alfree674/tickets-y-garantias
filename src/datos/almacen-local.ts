import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { juntar, type Aprendido } from './aprendido';
import { CambiadaEnOtroSitio, type AlmacenLocal, type Borrador, type Remitente, type Remoto, type Sinc } from './almacen';
import type { Sobre } from './drive/sobre';
import { mismoContenido } from './leer';
import { idsDeArchivos, reparacionVacia, type Archivo, type Compra } from './modelo';

interface Esquema extends DBSchema {
  compras: { key: string; value: Compra };
  archivos: { key: string; value: Archivo };
  varios: { key: string; value: unknown };
  sinc: { key: string; value: Sinc };
  remotos: { key: string; value: Remoto; indexes: { compra: string } };
  /** Ids de Drive pendientes de ir a la papelera. */
  basura: { key: string; value: string };
}

const VERSION = 3;
const TODO = ['compras', 'archivos', 'sinc', 'remotos', 'basura', 'varios'] as const;
type Tx = IDBPTransaction<Esquema, typeof TODO, 'readwrite'>;

const sincNueva = (id: string): Sinc => ({ id, drive: null, marca: null, enviando: null, pendiente: true, borrada: null, conflicto: null });

/** Pone lo que añadió la versión 3 a una compra guardada antes. */
function conIncidencias(c: Compra): Compra {
  return { ...c, productos: c.productos.map((p) => ({ ...p, incidencias: p.incidencias ?? [], reparaciones: p.reparaciones.map((r) => ({ ...reparacionVacia(r.desde), ...r })) })) };
}

/**
 * Para cambiar la estructura: sube VERSION y añade otro `if (desde < N)`.
 * Nunca borres almacenes ni compras aquí: son los datos del usuario.
 */
export function abrirAlmacenLocal(nombre = 'archivo-compras'): AlmacenLocal {
  let abierta: Promise<IDBPDatabase<Esquema>> | null = null;
  const db = () =>
    (abierta ??= openDB<Esquema>(nombre, VERSION, {
      async upgrade(d, desde, _hasta, tx) {
        if (desde < 1) {
          d.createObjectStore('compras', { keyPath: 'id' });
          d.createObjectStore('archivos', { keyPath: 'id' });
          d.createObjectStore('varios');
        }
        if (desde < 2) {
          d.createObjectStore('sinc', { keyPath: 'id' });
          d.createObjectStore('remotos', { keyPath: 'id' }).createIndex('compra', 'compra');
          d.createObjectStore('basura');
          // Lo que ya había en el dispositivo está sin subir.
          for (const c of await tx.objectStore('compras').getAll()) if (!c.prueba) await tx.objectStore('sinc').put(sincNueva(c.id));
        }
        if (desde > 0 && desde < 3) {
          const compras = tx.objectStore('compras');
          for (const c of await compras.getAll()) await compras.put(conIncidencias(c));
          const b = (await tx.objectStore('varios').get('borrador')) as Borrador | undefined;
          if (b) await tx.objectStore('varios').put({ ...b, compra: conIncidencias(b.compra) }, 'borrador');
          const sinc = tx.objectStore('sinc');
          for (const s of await sinc.getAll()) {
            const compra = s.conflicto?.sobre.compra;
            if (compra) await sinc.put({ ...s, conflicto: { ...s.conflicto!, sobre: { ...s.conflicto!.sobre, compra: conIncidencias(compra) } } });
          }
        }
      },
      // Otra ventana con una versión más nueva necesita actualizar la base.
      blocking(_a, _b, e) {
        (e.target as IDBDatabase).close();
        abierta = null;
      },
      terminated() {
        abierta = null;
      },
    }).catch((e) => {
      abierta = null;
      throw e;
    }));

  /** Hace `f` en un solo paso. Si falla algo, no se guarda nada. */
  async function aLaVez<T>(f: (tx: Tx) => Promise<T>): Promise<T> {
    const tx = (await db()).transaction(TODO, 'readwrite');
    try {
      const r = await f(tx);
      await tx.done;
      return r;
    } catch (e) {
      tx.done.catch(() => {});
      try {
        tx.abort();
      } catch {
        /* ya estaba cancelada */
      }
      throw e;
    }
  }

  /** Olvida los archivos de Drive que la compra ya no usa y los apunta para la papelera. */
  async function tirarSobras(tx: Tx, id: string, usados: Set<string>) {
    for (const r of await tx.objectStore('remotos').index('compra').getAll(id)) {
      if (usados.has(r.id)) continue;
      await tx.objectStore('basura').put(r.drive, r.drive);
      await tx.objectStore('remotos').delete(r.id);
    }
  }

  async function apuntarSobre(tx: Tx, sobre: Sobre) {
    for (const [id, a] of Object.entries(sobre.archivos)) await tx.objectStore('remotos').put({ ...a, id, compra: sobre.id, subido: true });
  }

  /** Cambia lo que hay en el dispositivo por lo que dice Drive. */
  async function poner(tx: Tx, drive: string, marca: string, sobre: Sobre) {
    const antes = await tx.objectStore('compras').get(sobre.id);
    const usados = new Set(sobre.compra ? idsDeArchivos(sobre.compra) : []);
    // Conserva en el dispositivo lo que la compra usa y Drive no tiene.
    if (antes) for (const a of idsDeArchivos(antes)) if (!usados.has(a) || sobre.archivos[a]) await tx.objectStore('archivos').delete(a);
    await apuntarSobre(tx, sobre);
    await tirarSobras(tx, sobre.id, usados);
    if (sobre.compra) await tx.objectStore('compras').put({ ...sobre.compra, prueba: false, rev: (antes?.rev ?? 0) + 1 });
    else await tx.objectStore('compras').delete(sobre.id);
    await tx.objectStore('sinc').put({ ...sincNueva(sobre.id), drive, marca, pendiente: false, borrada: sobre.borrada });
  }

  async function quitar(tx: Tx, c: Compra) {
    for (const a of idsDeArchivos(c)) await tx.objectStore('archivos').delete(a);
    await tx.objectStore('compras').delete(c.id);
  }

  return {
    async compras() {
      return (await db()).getAll('compras');
    },
    async archivo(id) {
      return (await db()).get('archivos', id);
    },
    async mini(id) {
      const r = await (await db()).get('remotos', id);
      return r && { tipo: r.tipo, url: r.mini };
    },
    guardar(compra, nuevos = []) {
      return aLaVez(async (tx) => {
        const compras = tx.objectStore('compras');
        const archivos = tx.objectStore('archivos');
        const antes = await compras.get(compra.id);
        if ((antes?.rev ?? 0) !== compra.rev) throw new CambiadaEnOtroSitio();
        const ahora = new Date().toISOString();
        const guardada: Compra = { ...compra, rev: compra.rev + 1, creada: compra.creada || ahora, modificada: ahora };
        const usados = new Set(idsDeArchivos(guardada));
        for (const a of nuevos) if (usados.has(a.id)) await archivos.put(a);
        // Quita solo los archivos que el usuario ha quitado de esta compra.
        if (antes) for (const id of idsDeArchivos(antes)) if (!usados.has(id)) await archivos.delete(id);
        await compras.put(guardada);
        if (!guardada.prueba) await tx.objectStore('sinc').put({ ...((await tx.objectStore('sinc').get(compra.id)) ?? sincNueva(compra.id)), pendiente: true, borrada: null });
        return guardada;
      });
    },
    borrar(id) {
      return aLaVez(async (tx) => {
        const c = await tx.objectStore('compras').get(id);
        if (c) await quitar(tx, c);
        const s = await tx.objectStore('sinc').get(id);
        if (s?.drive) await tx.objectStore('sinc').put({ ...s, pendiente: true, borrada: new Date().toISOString(), conflicto: null });
        else {
          // Nunca llegó a Drive, salvo quizá alguna foto.
          await tx.objectStore('sinc').delete(id);
          await tirarSobras(tx, id, new Set());
        }
      });
    },
    borrarPrueba() {
      return aLaVez(async (tx) => {
        const prueba = (await tx.objectStore('compras').getAll()).filter((c) => c.prueba);
        for (const c of prueba) await quitar(tx, c);
        return prueba.length;
      });
    },
    async borrador() {
      return (await db()).get('varios', 'borrador') as Promise<Borrador | undefined>;
    },
    async guardarBorrador(b) {
      if (b) await (await db()).put('varios', b, 'borrador');
      else await (await db()).delete('varios', 'borrador');
    },
    async remitente() {
      return ((await (await db()).get('varios', 'remitente')) as Remitente | undefined) ?? { nombre: '', contacto: '' };
    },
    async guardarRemitente(r) {
      await (await db()).put('varios', r, 'remitente');
    },
    async aprendido() {
      return ((await (await db()).get('varios', 'aprendido')) as Aprendido | undefined) ?? {};
    },
    async aprender(nuevo) {
      const tx = (await db()).transaction('varios', 'readwrite');
      await tx.store.put(juntar(((await tx.store.get('aprendido')) as Aprendido | undefined) ?? {}, nuevo), 'aprendido');
      await tx.done;
    },

    async sincs() {
      return (await db()).getAll('sinc');
    },
    envio(id) {
      return aLaVez(async (tx) => {
        const sinc = await tx.objectStore('sinc').get(id);
        if (!sinc?.pendiente || sinc.conflicto) return null;
        const compra = (await tx.objectStore('compras').get(id)) ?? null;
        if (!compra && !sinc.borrada) return null;
        return { sinc, compra, remotos: await tx.objectStore('remotos').index('compra').getAll(id) };
      });
    },
    async remoto(id) {
      return (await db()).get('remotos', id);
    },
    async apuntarRemoto(r) {
      await (await db()).put('remotos', r);
    },
    empezarEnvio(id, drive, marca, rev) {
      return aLaVez(async (tx) => {
        const s = await tx.objectStore('sinc').get(id);
        if (s) await tx.objectStore('sinc').put({ ...s, drive, enviando: { marca, rev } });
      });
    },
    confirmarEnvio(id, marca) {
      return aLaVez(async (tx) => {
        const s = await tx.objectStore('sinc').get(id);
        if (s?.enviando?.marca !== marca) return;
        const c = await tx.objectStore('compras').get(id);
        // Si se cambió mientras subía, queda pendiente otra vez.
        let pendiente = (c?.rev ?? 0) !== s.enviando.rev;
        // Y si alguna foto no llegó, también: hay que volver a intentarlo.
        for (const a of c ? idsDeArchivos(c) : []) {
          if (!(await tx.objectStore('remotos').get(a))?.subido && (await tx.objectStore('archivos').getKey(a))) pendiente = true;
        }
        await tx.objectStore('sinc').put({ ...s, marca, enviando: null, pendiente });
        if (pendiente) return;
        const usados = new Set(c ? idsDeArchivos(c) : []);
        await tirarSobras(tx, id, usados);
        for (const r of await tx.objectStore('remotos').index('compra').getAll(id)) if (r.subido) await tx.objectStore('archivos').delete(r.id);
      });
    },
    aplicarRemota(drive, marca, sobre) {
      return aLaVez(async (tx) => {
        const s = await tx.objectStore('sinc').get(sobre.id);
        const c = await tx.objectStore('compras').get(sobre.id);
        if (s?.marca === marca || s?.conflicto?.marca === marca) return 'igual';
        if (s?.pendiente && c) {
          const iguales = sobre.compra && mismoContenido({ ...c, prueba: false }, { ...sobre.compra, prueba: false });
          if (!iguales) {
            await tx.objectStore('sinc').put({ ...s, conflicto: { drive, marca, sobre } });
            return 'conflicto';
          }
        }
        await poner(tx, drive, marca, sobre);
        return s?.pendiente && s.borrada && sobre.compra ? 'recuperada' : 'aplicada';
      });
    },
    perdida(id) {
      return aLaVez(async (tx) => {
        const s = await tx.objectStore('sinc').get(id);
        if (!s) return;
        if (s.borrada) await tx.objectStore('sinc').delete(id);
        else await tx.objectStore('sinc').put({ ...s, drive: null, marca: null, enviando: null, pendiente: true });
        for (const r of await tx.objectStore('remotos').index('compra').getAll(id)) await tx.objectStore('remotos').put({ ...r, revisar: true });
      });
    },
    resolver(id, quedarse) {
      return aLaVez(async (tx) => {
        const s = await tx.objectStore('sinc').get(id);
        if (!s?.conflicto) return;
        const { drive, marca, sobre } = s.conflicto;
        if (quedarse === 'drive') return poner(tx, drive, marca, sobre);
        // El otro dispositivo pudo mandar a la papelera fotos que esta versión sigue usando.
        for (const r of await tx.objectStore('remotos').index('compra').getAll(id)) if (!sobre.archivos[r.id]) await tx.objectStore('remotos').put({ ...r, revisar: true });
        await apuntarSobre(tx, sobre);
        await tx.objectStore('sinc').put({ ...s, drive, marca, enviando: null, pendiente: true, conflicto: null });
      });
    },
    async basura() {
      return (await db()).getAll('basura');
    },
    async tirada(drive) {
      await (await db()).delete('basura', drive);
    },
    vaciar() {
      return aLaVez(async (tx) => {
        if ((await tx.objectStore('sinc').getAll()).some((s) => s.pendiente)) throw new Error('Quedan cambios sin subir.');
        for (const c of await tx.objectStore('compras').getAll()) if (!c.prueba) await quitar(tx, c);
        await tx.objectStore('sinc').clear();
        await tx.objectStore('remotos').clear();
        await tx.objectStore('basura').clear();
        for (const k of ['cuenta', 'carpeta', 'ultima', 'remitente', 'aprendido', 'aprendido-drive', 'aprendido-subido']) await tx.objectStore('varios').delete(k);
      });
    },
    async leerVario<T>(clave: string) {
      return (await db()).get('varios', clave) as Promise<T | undefined>;
    },
    async guardarVario(clave, valor) {
      await (await db()).put('varios', valor, clave);
    },
  };
}
