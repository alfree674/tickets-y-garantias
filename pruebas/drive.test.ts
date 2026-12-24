import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AlmacenLocal } from '../src/datos/almacen';
import { abrirAlmacenLocal } from '../src/datos/almacen-local';
import { abrirDrive, ErrorDrive, SesionCaducada, SinConexion } from '../src/datos/drive/api';
import { sincronizar } from '../src/datos/drive/sincronizar';
import { incidenciaVacia, nuevoId, type Archivo, type Compra } from '../src/datos/modelo';
import { driveFalso } from './drive-falso';
import { compra } from './fabrica';

const archivo = (n = 3): Archivo => ({ id: nuevoId(), nombre: 'a.jpg', tipo: 'image/jpeg', bytes: crypto.getRandomValues(new Uint8Array(n)).buffer, creado: '2026-01-01' });
const MINI = 'data:image/jpeg;base64,AAAA';

let g: ReturnType<typeof driveFalso>;
let movil: ReturnType<typeof aparato>;
let ordenador: ReturnType<typeof aparato>;

function aparato() {
  const a: AlmacenLocal = abrirAlmacenLocal(nuevoId());
  const api = abrirDrive(() => g.TOKEN, { pedir: g.fetch, espera: 0 });
  return {
    a,
    api,
    sinc: () => sincronizar(a, api, async () => MINI),
    compras: () => a.compras(),
    una: async (id: string) => (await a.compras()).find((c) => c.id === id)!,
    estado: async (id: string) => (await a.sincs()).find((s) => s.id === id),
  };
}
/** Una compra con ticket, ya igual en los dos dispositivos. */
async function repartida(x: Partial<Compra> = {}) {
  const f = archivo();
  const c = await movil.a.guardar(compra({ ticket: [f.id], ...x }), [f]);
  await movil.sinc();
  await ordenador.sinc();
  return { c, f };
}
const cambiar = async (d: typeof movil, id: string, x: Partial<Compra>, n: Archivo[] = []) => d.a.guardar({ ...(await d.una(id)), ...x }, n);

beforeEach(() => {
  g = driveFalso();
  movil = aparato();
  ordenador = aparato();
});

describe('subir a Drive', () => {
  it('sube la compra y sus fotos, y después las suelta del dispositivo', async () => {
    const { c, f } = await repartida();
    expect(g.de('carpeta')).toHaveLength(1);
    const [foto] = g.de('archivo');
    expect(foto.bytes).toEqual(Buffer.from(f.bytes));
    expect(foto.name).toBe('2026-12-15 Tienda, ticket.jpg');
    expect(foto.parents).toEqual([g.de('carpeta')[0].id]);
    expect(await movil.a.archivo(f.id)).toBeUndefined();
    expect(await movil.a.mini(f.id)).toEqual({ tipo: 'image/jpeg', url: MINI });
    expect((await movil.estado(c.id))!.pendiente).toBe(false);
  });
  it('sube también las reclamaciones con sus fotos, y llegan al otro dispositivo', async () => {
    const f = archivo();
    const i = { ...incidenciaVacia('2026-12-16'), problema: 'No enciende', archivos: [f.id] };
    const c = await movil.a.guardar(compra({}, { nombre: 'Radio', incidencias: [i] }), [f]);
    await movil.sinc();
    await ordenador.sinc();
    expect(g.de('archivo')[0].name).toBe('2026-12-15 Tienda, Radio, reclamación 2026-12-16.jpg');
    expect((await ordenador.una(c.id)).productos[0].incidencias).toEqual([i]);
  });
  it('no toca las fotos del dispositivo si falla la subida', async () => {
    const f = archivo();
    const c = await movil.a.guardar(compra({ ticket: [f.id] }), [f]);
    g.alPedir = (p) => (p.startsWith('POST /upload') ? g.fallo(500) : undefined);
    await expect(movil.sinc()).rejects.toThrow(ErrorDrive);
    expect(await movil.a.archivo(f.id)).toBeDefined();
    expect((await movil.estado(c.id))!.pendiente).toBe(true);
  });
  it('si la foto llega dañada, la conserva y lo vuelve a intentar', async () => {
    const f = archivo();
    await movil.a.guardar(compra({ ticket: [f.id] }), [f]);
    const bueno = g.fetch;
    let roto = true;
    const api = abrirDrive(() => g.TOKEN, {
      espera: 0,
      pedir: (async (u: string, o: RequestInit) => {
        const r = await bueno(u, o);
        if (!roto || !u.includes('/upload/')) return r;
        return new Response(JSON.stringify({ ...(await r.json()), sha256Checksum: 'otra' }));
      }) as typeof fetch,
    });
    expect((await sincronizar(movil.a, api, async () => null)).sinSubir).toBe(1);
    expect(await movil.a.archivo(f.id)).toBeDefined();
    roto = false;
    await movil.sinc();
    expect(await movil.a.archivo(f.id)).toBeUndefined();
    expect(g.de('archivo').filter((x) => !x.trashed)).toHaveLength(1);
  });
  it('las compras de prueba nunca se suben', async () => {
    await movil.a.guardar(compra({ prueba: true }));
    await movil.sinc();
    expect(g.de('compra')).toHaveLength(0);
  });
  it('si se pierde la respuesta, al repetir no duplica ni da un conflicto falso', async () => {
    const f = archivo();
    const c = await movil.a.guardar(compra({ ticket: [f.id] }), [f]);
    for (const [cuando, vez] of [['POST /upload', 0], ['POST /upload', 1], ['PATCH /upload', 0]] as const) {
      if (cuando === 'PATCH /upload') await cambiar(movil, c.id, { tienda: 'Otra' });
      let n = 0;
      g.perder = (p) => p.startsWith(cuando) && n++ === vez;
      await movil.sinc().catch((e) => expect(e).toBeInstanceOf(SinConexion));
      g.perder = () => false;
      await cambiar(movil, c.id, { tienda: `Después de ${cuando} ${vez}` });
      await movil.sinc();
      await movil.sinc();
      expect((await movil.estado(c.id))).toMatchObject({ pendiente: false, conflicto: null });
    }
    expect(g.de('compra')).toHaveLength(1);
    expect(g.de('archivo')).toHaveLength(1);
    expect(g.json(c.id).compra.tienda).toBe('Después de PATCH /upload 0');
  });
  it('sube por partes lo que pasa de 5 MB', async () => {
    const f = archivo(60_000);
    f.bytes = new Uint8Array(6_000_000).buffer;
    await movil.a.guardar(compra({ ticket: [f.id] }), [f]);
    await movil.sinc();
    expect(g.peticiones.filter((p) => p === 'PUT /upload/drive/v3/files')).toHaveLength(1);
    expect(g.de('archivo')[0].bytes).toHaveLength(6_000_000);
  });
  it('lo que se cambia mientras sube queda pendiente', async () => {
    const c = await movil.a.guardar(compra());
    let hecho: Promise<unknown> | null = null;
    const pedir = (async (u: string, o: RequestInit) => {
      if (!hecho && u.includes('/upload/')) await (hecho = cambiar(movil, c.id, { tienda: 'Mientras' }));
      return g.fetch(u, o);
    }) as typeof fetch;
    await sincronizar(movil.a, abrirDrive(() => g.TOKEN, { pedir }), async () => null);
    expect((await movil.estado(c.id))!.pendiente).toBe(true);
    await movil.sinc();
    expect(g.json(c.id).compra.tienda).toBe('Mientras');
  });
  it('un fallo con una compra no impide subir las demás', async () => {
    const f = archivo();
    await movil.a.guardar(compra({ ticket: [f.id] }), [f]);
    const buena = await movil.a.guardar(compra());
    let primera = true;
    g.alPedir = (p) => {
      if (p.startsWith('POST /upload') && primera) return (primera = false), g.fallo(400, 'badRequest');
    };
    await expect(movil.sinc()).rejects.toThrow('400');
    expect(g.de('compra').length + (await movil.a.sincs()).filter((s) => s.pendiente).length).toBe(2);
    await movil.sinc();
    expect(g.json(buena.id)).toBeDefined();
    expect(g.de('compra')).toHaveLength(2);
  });
  it('reintenta si Google pide ir más despacio, y distingue el permiso caducado', async () => {
    let n = 0;
    g.alPedir = () => (n++ < 2 ? g.fallo(403, 'userRateLimitExceeded') : undefined);
    await movil.sinc();
    await expect(sincronizar(movil.a, abrirDrive(() => 'viejo', { pedir: g.fetch }), async () => null)).rejects.toThrow(SesionCaducada);
    await expect(sincronizar(movil.a, abrirDrive(() => null, { pedir: g.fetch }), async () => null)).rejects.toThrow(SesionCaducada);
  });
});

describe('dos dispositivos', () => {
  it('lo de uno llega al otro, y la foto se puede bajar', async () => {
    const { c, f } = await repartida();
    const alli = await ordenador.una(c.id);
    expect(alli).toMatchObject({ tienda: 'Tienda', ticket: [f.id] });
    const r = await ordenador.a.remoto(f.id);
    expect(new Uint8Array(await ordenador.api.bajar(r!.drive))).toEqual(new Uint8Array(f.bytes));
    await cambiar(ordenador, c.id, { tienda: 'Desde el ordenador' });
    await ordenador.sinc();
    await movil.sinc();
    expect((await movil.una(c.id)).tienda).toBe('Desde el ordenador');
  });
  it('sin cambios no sube nada', async () => {
    await repartida();
    g.peticiones.length = 0;
    await movil.sinc();
    expect(g.peticiones.every((p) => p.startsWith('GET'))).toBe(true);
  });
  it('si cambia en los dos, no pisa ninguno y deja elegir', async () => {
    for (const quedarse of ['aqui', 'drive'] as const) {
      const { c } = await repartida();
      await cambiar(movil, c.id, { tienda: 'Móvil' });
      await cambiar(ordenador, c.id, { tienda: 'Ordenador' });
      await ordenador.sinc();
      await movil.sinc();
      await movil.sinc();
      expect((await movil.una(c.id)).tienda).toBe('Móvil');
      expect(g.json(c.id).compra.tienda).toBe('Ordenador');
      expect((await movil.estado(c.id))!.conflicto!.sobre.compra!.tienda).toBe('Ordenador');
      await movil.a.resolver(c.id, quedarse);
      await movil.sinc();
      await ordenador.sinc();
      const queda = quedarse === 'aqui' ? 'Móvil' : 'Ordenador';
      for (const d of [movil, ordenador]) expect((await d.una(c.id)).tienda).toBe(queda);
      expect((await movil.estado(c.id))).toMatchObject({ pendiente: false, conflicto: null });
    }
  });
  it('mira otra vez Drive justo antes de escribir', async () => {
    const { c } = await repartida();
    const f = archivo();
    await cambiar(ordenador, c.id, { tienda: 'Ordenador' });
    await cambiar(movil, c.id, { ticket: [f.id] }, [f]);
    // El ordenador guarda mientras el móvil sube la foto.
    let hecho = false;
    const pedir = (async (u: string, o: RequestInit) => {
      if (!hecho && u.includes('/upload/')) {
        hecho = true;
        await ordenador.sinc();
      }
      return g.fetch(u, o);
    }) as typeof fetch;
    await sincronizar(movil.a, abrirDrive(() => g.TOKEN, { pedir }), async () => null);
    expect(g.json(c.id).compra.tienda).toBe('Ordenador');
    expect((await movil.estado(c.id))!.conflicto).not.toBeNull();
    expect(await movil.a.archivo(f.id)).toBeDefined();
  });
  it('el mismo cambio en los dos no es un conflicto', async () => {
    const { c } = await repartida();
    for (const d of [movil, ordenador]) await cambiar(d, c.id, { tienda: 'Igual' });
    await ordenador.sinc();
    await movil.sinc();
    expect((await movil.estado(c.id))).toMatchObject({ pendiente: false, conflicto: null });
  });
  it('al elegir la de aquí recupera las fotos que el otro tiró', async () => {
    const { c, f } = await repartida();
    await cambiar(ordenador, c.id, { ticket: [] });
    await ordenador.sinc();
    expect(g.de('archivo')[0].trashed).toBe(true);
    await cambiar(movil, c.id, { tienda: 'Móvil' });
    await movil.sinc();
    await movil.a.resolver(c.id, 'aqui');
    await movil.sinc();
    await ordenador.sinc();
    expect(g.de('archivo')[0].trashed).toBe(false);
    expect((await ordenador.una(c.id)).ticket).toEqual([f.id]);
    expect(await ordenador.a.remoto(f.id)).toBeDefined();
  });
});

describe('borrar', () => {
  it('se borra en los dos y las fotos van a la papelera', async () => {
    const { c } = await repartida();
    await movil.a.borrar(c.id);
    await movil.sinc();
    await ordenador.sinc();
    expect(await ordenador.compras()).toHaveLength(0);
    expect(g.de('archivo')[0].trashed).toBe(true);
    expect(g.json(c.id).compra).toBeNull();
    await movil.sinc();
    expect(await movil.compras()).toHaveLength(0);
  });
  it('si el otro la había cambiado, se conserva', async () => {
    const { c } = await repartida();
    await cambiar(ordenador, c.id, { tienda: 'Cambiada' });
    await ordenador.sinc();
    await movil.a.borrar(c.id);
    expect((await movil.sinc()).recuperadas).toBe(1);
    expect((await movil.una(c.id)).tienda).toBe('Cambiada');
    expect(g.de('archivo')[0].trashed).toBe(false);
  });
  it('si se borró en el otro y aquí se cambió, pregunta', async () => {
    const { c } = await repartida();
    await ordenador.a.borrar(c.id);
    await ordenador.sinc();
    await cambiar(movil, c.id, { tienda: 'Cambiada' });
    await movil.sinc();
    expect((await movil.estado(c.id))!.conflicto!.sobre.compra).toBeNull();
    await movil.a.resolver(c.id, 'aqui');
    await movil.sinc();
    await ordenador.sinc();
    expect((await ordenador.una(c.id)).tienda).toBe('Cambiada');
    expect(g.de('archivo')[0].trashed).toBe(false);
  });
  it('quitar una foto la manda a la papelera sin tocar las demás', async () => {
    const [x, y] = [archivo(), archivo()];
    const c = await movil.a.guardar(compra({ ticket: [x.id, y.id] }), [x, y]);
    await movil.sinc();
    await cambiar(movil, c.id, { ticket: [y.id] });
    await movil.sinc();
    expect(g.de('archivo').map((f) => f.trashed)).toEqual([true, false]);
  });
  it('lo que se tira a mano en Drive no borra la compra: se recupera', async () => {
    const { c } = await repartida();
    g.de('compra')[0].trashed = true;
    await movil.sinc();
    expect(g.de('compra')[0].trashed).toBe(false);
    g.de('carpeta')[0].trashed = true;
    await ordenador.sinc();
    expect(g.de('carpeta')[0].trashed).toBe(false);
    g.archivos.delete(g.de('compra')[0].id);
    await movil.sinc();
    await ordenador.sinc();
    expect(g.de('compra')).toHaveLength(1);
    expect(g.json(c.id).compra.tienda).toBe('Tienda');
    for (const d of [movil, ordenador]) {
      expect(await d.compras()).toHaveLength(1);
      expect((await d.estado(c.id))).toMatchObject({ pendiente: false, conflicto: null });
    }
  });
});

describe('proteger los datos', () => {
  it('no toca lo guardado con una versión más nueva ni lo que no entiende', async () => {
    const { c } = await repartida();
    const f = g.de('compra')[0];
    const nuevo = Buffer.from(JSON.stringify({ ...g.json(c.id), formato: 99 }));
    Object.assign(f, { bytes: nuevo, appProperties: { ...f.appProperties, marca: 'x' } });
    await cambiar(movil, c.id, { tienda: 'Aquí' });
    expect(await movil.sinc()).toMatchObject({ versionNueva: true, ilegibles: 1 });
    expect(g.de('compra')[0].bytes).toEqual(nuevo);
    expect((await movil.una(c.id)).tienda).toBe('Aquí');
  });
  it('vaciar no deja perder lo que falta por subir', async () => {
    const { c } = await repartida();
    await cambiar(movil, c.id, { tienda: 'Sin subir' });
    await expect(movil.a.vaciar()).rejects.toThrow();
    expect(await movil.compras()).toHaveLength(1);
    await movil.sinc();
    await movil.a.guardar(compra({ prueba: true }));
    await movil.a.vaciar();
    expect((await movil.compras()).map((x) => x.prueba)).toEqual([true]);
    await movil.sinc();
    expect(await movil.compras()).toHaveLength(2);
  });
  it('al actualizar la app conserva lo de la versión anterior y lo deja por subir', async () => {
    const nombre = nuevoId();
    const vieja = await openDB(nombre, 1, {
      upgrade(d) {
        d.createObjectStore('compras', { keyPath: 'id' });
        d.createObjectStore('archivos', { keyPath: 'id' });
        d.createObjectStore('varios');
      },
    });
    const f = archivo();
    const [mia, prueba] = [compra({ ticket: [f.id], rev: 1 }), compra({ prueba: true, rev: 1 })];
    for (const c of [mia, prueba]) await vieja.put('compras', c);
    await vieja.put('archivos', f);
    vieja.close();
    const a = abrirAlmacenLocal(nombre);
    expect(await a.compras()).toHaveLength(2);
    expect(await a.archivo(f.id)).toBeDefined();
    expect((await a.sincs()).map((s) => [s.id, s.pendiente])).toEqual([[mia.id, true]]);
  });
});

describe('lo aprendido al leer', () => {
  const e = (bien: string | null, dia: number) => ({ bien, cuando: `2026-12-0${dia}T00:00:00.000Z` });
  const bienes = async (d: typeof movil) => Object.fromEntries(Object.entries(await d.a.aprendido()).map(([k, x]) => [k, x.bien]));

  it('pasa de un dispositivo a otro y no toca las compras', async () => {
    const { c } = await repartida();
    const antes = g.de('compra')[0];
    await movil.a.aprender({ 'palabra:xurrelo': e('churrelo', 1) });
    await movil.sinc();
    await ordenador.sinc();
    expect(await bienes(ordenador)).toEqual({ 'palabra:xurrelo': 'churrelo' });
    expect(g.de('compra')).toEqual([antes]);
    expect((await movil.una(c.id)).rev).toBe(c.rev);
    // Sin cambios, no se vuelve a bajar ni a subir.
    g.peticiones.length = 0;
    await movil.sinc();
    await ordenador.sinc();
    expect(g.peticiones.filter((p) => !p.startsWith('GET /drive/v3/files'))).toEqual([]);
    const [f] = g.de('aprendido');
    expect(g.peticiones.some((p) => p.includes(f.id))).toBe(false);
  });
  it('sin nada aprendido no crea ningún archivo', async () => {
    await movil.sinc();
    expect(g.de('aprendido')).toEqual([]);
  });
  it('junta lo de los dos, y olvidar llega al otro', async () => {
    await movil.a.aprender({ 'palabra:uno': e('Uno1', 1), 'palabra:dos': e('movil', 3) });
    await ordenador.a.aprender({ 'palabra:dos': e('ordenador', 2), 'tienda:tres': e('Tres', 1) });
    for (const d of [movil, ordenador, movil]) await d.sinc();
    expect(await bienes(movil)).toEqual({ 'palabra:uno': 'Uno1', 'palabra:dos': 'movil', 'tienda:tres': 'Tres' });
    expect(await ordenador.a.aprendido()).toEqual(await movil.a.aprendido());
    await ordenador.a.aprender({ 'palabra:uno': e(null, 4) });
    for (const d of [ordenador, movil]) await d.sinc();
    expect((await bienes(movil))['palabra:uno']).toBeNull();
    expect(g.de('aprendido')).toHaveLength(1);
  });
  it('si los dos crean el archivo a la vez, queda uno con todo', async () => {
    // El ordenador no ve todavía el del móvil.
    await movil.a.aprender({ 'palabra:uno': e('Uno1', 1) });
    await movil.sinc();
    const [f] = g.de('aprendido');
    f.trashed = true;
    await ordenador.a.aprender({ 'palabra:dos': e('Dos2', 1) });
    await ordenador.sinc();
    f.trashed = false;
    for (const d of [movil, ordenador, movil]) await d.sinc();
    expect(g.de('aprendido').filter((x) => !x.trashed)).toHaveLength(1);
    expect(await bienes(movil)).toEqual({ 'palabra:uno': 'Uno1', 'palabra:dos': 'Dos2' });
    expect(await ordenador.a.aprendido()).toEqual(await movil.a.aprendido());
  });
  it('si otro dispositivo lo cambia en mitad de la subida, no se pierde nada', async () => {
    await movil.a.aprender({ 'palabra:uno': e('Uno1', 1) });
    await movil.sinc();
    await ordenador.sinc();
    await ordenador.a.aprender({ 'palabra:dos': e('Dos2', 1) });
    await movil.a.aprender({ 'palabra:tres': e('Tres3', 1) });
    const [f] = g.de('aprendido');
    let hecho = false;
    let otro: Promise<unknown> | null = null;
    const colar = movil.api.mirar;
    movil.api.mirar = async (id) => {
      if (id === f.id && !hecho) { hecho = true; otro = ordenador.sinc(); await otro; }
      return colar(id);
    };
    await movil.sinc();
    await ordenador.sinc();
    expect(hecho).toBe(true);
    expect(await bienes(ordenador)).toEqual({ 'palabra:uno': 'Uno1', 'palabra:dos': 'Dos2', 'palabra:tres': 'Tres3' });
  });
  it('un archivo que no entiende se queda como está', async () => {
    await movil.a.aprender({ 'palabra:uno': e('Uno1', 1) });
    await movil.sinc();
    const [f] = g.de('aprendido');
    const raro = Buffer.from('{"formato":99}');
    g.archivos.set(f.id, { ...f, bytes: raro, appProperties: { ...f.appProperties, marca: 'nueva' } });
    await movil.sinc();
    await ordenador.sinc();
    expect(g.archivos.get(f.id)).toMatchObject({ bytes: raro, trashed: false });
    expect(await bienes(ordenador)).toEqual({ 'palabra:uno': 'Uno1' });
  });
  it('al desconectar se quita del dispositivo y al volver se recupera', async () => {
    await movil.a.aprender({ 'palabra:uno': e('Uno1', 1) });
    await movil.sinc();
    await movil.a.vaciar();
    expect(await movil.a.aprendido()).toEqual({});
    await movil.sinc();
    expect(await bienes(movil)).toEqual({ 'palabra:uno': 'Uno1' });
  });
});
