import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirAlmacenLocal } from '../src/datos/almacen-local';
import type { Almacen } from '../src/datos/almacen';
import { nuevoId, type Archivo } from '../src/datos/modelo';
import { medidas } from '../src/datos/imagenes';
import { openDB } from 'idb';
import { compra, producto } from './fabrica';

const archivo = (): Archivo => ({ id: nuevoId(), nombre: 'a.jpg', tipo: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]).buffer, creado: '' });
let a: Almacen;
let nombre: string;
beforeEach(() => {
  nombre = nuevoId();
  a = abrirAlmacenLocal(nombre);
});

describe('guardado en el dispositivo', () => {
  it('al actualizar conserva las compras de la versión anterior y les pone lo que falta', async () => {
    const { incidencias: _i, ...viejo } = producto({ nombre: 'Horno', reparaciones: [{ desde: '2026-01-02', hasta: null }] as never });
    const c = { ...compra(), rev: 3, productos: [viejo] };
    const vieja = await openDB(nombre, 2, {
      upgrade(d) {
        for (const n of ['compras', 'archivos', 'sinc']) d.createObjectStore(n, { keyPath: 'id' });
        d.createObjectStore('remotos', { keyPath: 'id' }).createIndex('compra', 'compra');
        for (const n of ['varios', 'basura']) d.createObjectStore(n);
      },
    });
    const f = archivo();
    await vieja.put('compras', c);
    await vieja.put('archivos', f);
    await vieja.put('varios', { compra: c, archivos: [] }, 'borrador');
    vieja.close();
    const [d] = await a.compras();
    expect(d).toMatchObject({ id: c.id, rev: 3, productos: [{ nombre: 'Horno', incidencias: [], reparaciones: [{ desde: '2026-01-02', hasta: null, enGarantia: true }] }] });
    expect((await a.borrador())!.compra.productos[0].incidencias).toEqual([]);
    expect(await a.archivo(f.id)).toBeDefined();
    expect((await a.guardar(d)).rev).toBe(4);
  });
  it('guarda la compra con sus fotos y sigue ahí al volver a abrir', async () => {
    const f = archivo();
    await a.guardar(compra({ ticket: [f.id] }), [f]);
    const otra = abrirAlmacenLocal(nombre);
    expect(await otra.compras()).toHaveLength(1);
    expect(new Uint8Array((await otra.archivo(f.id))!.bytes)).toEqual(new Uint8Array([1, 2, 3]));
  });
  it('no pisa un cambio hecho en otra ventana', async () => {
    const v1 = await a.guardar(compra());
    await a.guardar({ ...v1, tienda: 'Primera' });
    await expect(a.guardar({ ...v1, tienda: 'Segunda' })).rejects.toThrow('ha cambiado');
    expect((await a.compras())[0].tienda).toBe('Primera');
  });
  it('si falla, no deja nada a medias', async () => {
    const v1 = await a.guardar(compra());
    await a.guardar(v1);
    const f = archivo();
    await expect(a.guardar({ ...v1, ticket: [f.id] }, [f])).rejects.toThrow();
    expect(await a.archivo(f.id)).toBeUndefined();
  });
  it('quitar una foto borra solo esa', async () => {
    const [x, y] = [archivo(), archivo()];
    const v1 = await a.guardar(compra({ ticket: [x.id, y.id] }), [x, y]);
    await a.guardar({ ...v1, ticket: [y.id] });
    expect(await a.archivo(x.id)).toBeUndefined();
    expect(await a.archivo(y.id)).toBeDefined();
  });
  it('borrar los datos de prueba no toca los tuyos', async () => {
    const f = archivo();
    const mia = compra({ ticket: [f.id] });
    await a.guardar(mia, [f]);
    await a.guardar(compra({ prueba: true }));
    expect(await a.borrarPrueba()).toBe(1);
    expect((await a.compras()).map((c) => c.id)).toEqual([mia.id]);
    expect(await a.archivo(f.id)).toBeDefined();
  });
  it('conserva y descarta el borrador', async () => {
    const c = compra({ tienda: 'A medias' });
    await a.guardarBorrador({ compra: c, archivos: [] });
    expect((await a.borrador())?.compra.tienda).toBe('A medias');
    await a.guardarBorrador(null);
    expect(await a.borrador()).toBeUndefined();
  });
});

describe('tamaño de las fotos', () => {
  it('reduce sin perder la letra de los tickets largos', () => {
    expect(medidas(4000, 3000, 'documento')).toEqual({ ancho: 2200, alto: 1650 });
    expect(medidas(1500, 9000, 'documento')).toEqual({ ancho: 1200, alto: 7200 });
    expect(medidas(4000, 3000, 'producto')).toEqual({ ancho: 1000, alto: 750 });
  });
  it('nunca agranda', () => expect(medidas(300, 200, 'documento')).toEqual({ ancho: 300, alto: 200 }));
});
