import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AlmacenLocal } from '../src/datos/almacen';
import { abrirAlmacenLocal } from '../src/datos/almacen-local';
import { abrirCopia, exportar } from '../src/datos/copia';
import { leerCompra } from '../src/datos/leer';
import { incidenciaVacia, nuevoId, reparacionVacia, type Archivo } from '../src/datos/modelo';
import { compra } from './fabrica';

const archivo = (tipo = 'image/jpeg'): Archivo => ({ id: nuevoId(), nombre: 'ticket.x', tipo, bytes: crypto.getRandomValues(new Uint8Array(500)).buffer, creado: '2026-01-01' });
let a: AlmacenLocal;
let b: AlmacenLocal;
beforeEach(() => {
  a = abrirAlmacenLocal(nuevoId());
  b = abrirAlmacenLocal(nuevoId());
});

describe('copia completa', () => {
  it('lo exportado vuelve igual en otro dispositivo, sin las de prueba', async () => {
    const [f, pdf, foto] = [archivo(), archivo('application/pdf'), archivo()];
    const c = await a.guardar(
      compra(
        { ticket: [f.id], canal: 'online', condiciones: { devolucion: { tipo: 'dias', dias: 30, desde: 'entrega' }, garantiaMeses: 24, texto: 'Ñ «hola»', consultadas: '2026-12-15', capturas: [] } },
        { docs: { garantia: [], montaje: [pdf.id], uso: [] }, comercial: { meses: 48, quien: 'la marca' }, reparaciones: [{ ...reparacionVacia('2026-12-16'), notas: 'Taller' }], incidencias: [{ ...incidenciaVacia('2026-12-16'), problema: 'Falla', archivos: [foto.id], enviada: '2026-12-17', carta: 'Hola', notas: [{ fecha: '2026-12-18', texto: 'Llaman' }], cerrada: { fecha: '2026-12-19', resultado: 'reparado' } }], salida: { tipo: 'vendido', fecha: '2026-12-20' }, correcciones: { devolucion: '2027-01-01', garantia: null } },
      ),
      [f, pdf, foto],
    );
    await a.guardar(compra({ prueba: true }));
    const { zip, compras, faltan } = await exportar(a);
    expect([compras, faltan]).toEqual([1, 0]);
    const copia = await abrirCopia(b, zip);
    expect(copia.nuevas).toHaveLength(1);
    await copia.importar(false);
    const [d] = await b.compras();
    expect({ ...d, modificada: '' }).toEqual({ ...c, modificada: '' });
    for (const x of [f, pdf, foto]) expect(new Uint8Array((await b.archivo(x.id))!.bytes)).toEqual(new Uint8Array(x.bytes));
    expect((await b.sincs())[0].pendiente).toBe(true);
    expect((await abrirCopia(b, zip)).iguales).toBe(1);
  });
  it('lleva lo aprendido al leer', async () => {
    await a.guardar(compra());
    await a.aprender({ 'palabra:xurrelo': { bien: 'churrelo', cuando: '2026-12-01T00:00:00.000Z' } });
    await (await abrirCopia(b, (await exportar(a)).zip)).importar(false);
    expect(await b.aprendido()).toEqual(await a.aprendido());
  });
  it('no pisa lo que ha cambiado si no se pide, ni borra lo demás', async () => {
    const c = await a.guardar(compra({ tienda: 'Antes' }));
    const { zip } = await exportar(a);
    await a.guardar({ ...c, tienda: 'Ahora' });
    await a.guardar(compra({ tienda: 'Otra' }));
    const copia = await abrirCopia(a, zip);
    expect(copia.distintas).toHaveLength(1);
    await copia.importar(false);
    expect((await a.compras()).map((x) => x.tienda).sort()).toEqual(['Ahora', 'Otra']);
    await copia.importar(true);
    expect((await a.compras()).map((x) => x.tienda).sort()).toEqual(['Antes', 'Otra']);
  });
  it('rechaza lo que no es una copia', async () => {
    await expect(abrirCopia(a, new Blob(['hola']))).rejects.toThrow('no es una copia');
  });
});

describe('leer datos de fuera', () => {
  it('lo guardado antes de la versión 0.6 sigue valiendo', () => {
    const c = leerCompra({ id: 'x', fecha: '2026-01-02', productos: [{ id: 'p', reparaciones: [{ desde: '2026-02-01', hasta: '2026-02-09' }] }] })!;
    expect(c.productos[0]).toMatchObject({ incidencias: [], reparaciones: [{ desde: '2026-02-01', hasta: '2026-02-09', enGarantia: true, notas: '', incidencia: null }] });
  });
  it('completa lo que falte y descarta lo que no vale', () => {
    const c = leerCompra({ id: 'x', fecha: '2026-01-02', ticket: ['ok', '../mal', 3], productos: [{ id: 'p', centimos: -1, entrega: 'ayer', salida: { tipo: 'roto', fecha: '2026-01-02' } }] })!;
    expect(c.ticket).toEqual(['ok']);
    expect(c.productos[0]).toMatchObject({ centimos: null, entrega: null, salida: null, docs: { garantia: [] } });
    expect(leerCompra({ id: 'x', fecha: '2026-01-02', productos: [] })).toBeNull();
    expect(leerCompra(null)).toBeNull();
  });
});
