import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { CambiadaEnOtroSitio, type Almacen, type Borrador } from './almacen';
import { idsDeArchivos, type Archivo, type Compra } from './modelo';

interface Esquema extends DBSchema {
  compras: { key: string; value: Compra };
  archivos: { key: string; value: Archivo };
  varios: { key: string; value: unknown };
}

const VERSION = 1;

/**
 * Para cambiar la estructura: sube VERSION y añade otro `if (desde < N)`.
 * Nunca borres almacenes ni compras aquí: son los datos del usuario.
 */
export function abrirAlmacenLocal(nombre = 'archivo-compras'): Almacen {
  let abierta: Promise<IDBPDatabase<Esquema>> | null = null;
  const db = () =>
    (abierta ??= openDB<Esquema>(nombre, VERSION, {
      upgrade(d, desde) {
        if (desde < 1) {
          d.createObjectStore('compras', { keyPath: 'id' });
          d.createObjectStore('archivos', { keyPath: 'id' });
          d.createObjectStore('varios');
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

  return {
    async compras() {
      return (await db()).getAll('compras');
    },
    async archivo(id) {
      return (await db()).get('archivos', id);
    },
    async guardar(compra, nuevos = []) {
      const tx = (await db()).transaction(['compras', 'archivos'], 'readwrite');
      const compras = tx.objectStore('compras');
      const archivos = tx.objectStore('archivos');
      try {
        const antes = await compras.get(compra.id);
        if ((antes?.rev ?? 0) !== compra.rev) throw new CambiadaEnOtroSitio();
        const ahora = new Date().toISOString();
        const guardada: Compra = { ...compra, rev: compra.rev + 1, creada: compra.creada || ahora, modificada: ahora };
        const usados = new Set(idsDeArchivos(guardada));
        for (const a of nuevos) if (usados.has(a.id)) await archivos.put(a);
        // Quita solo los archivos que el usuario ha quitado de esta compra.
        if (antes) for (const id of idsDeArchivos(antes)) if (!usados.has(id)) await archivos.delete(id);
        await compras.put(guardada);
        await tx.done;
        return guardada;
      } catch (e) {
        tx.done.catch(() => {});
        try {
          tx.abort();
        } catch {
          /* ya estaba cancelada */
        }
        throw e;
      }
    },
    async borrar(id) {
      const tx = (await db()).transaction(['compras', 'archivos'], 'readwrite');
      const c = await tx.objectStore('compras').get(id);
      if (c) for (const a of idsDeArchivos(c)) await tx.objectStore('archivos').delete(a);
      await tx.objectStore('compras').delete(id);
      await tx.done;
    },
    async borrarPrueba() {
      const tx = (await db()).transaction(['compras', 'archivos'], 'readwrite');
      const prueba = (await tx.objectStore('compras').getAll()).filter((c) => c.prueba);
      for (const c of prueba) {
        for (const a of idsDeArchivos(c)) await tx.objectStore('archivos').delete(a);
        await tx.objectStore('compras').delete(c.id);
      }
      await tx.done;
      return prueba.length;
    },
    async borrador() {
      return (await db()).get('varios', 'borrador') as Promise<Borrador | undefined>;
    },
    async guardarBorrador(b) {
      if (b) await (await db()).put('varios', b, 'borrador');
      else await (await db()).delete('varios', 'borrador');
    },
  };
}
