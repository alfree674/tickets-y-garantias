import { expect, it } from 'vitest';
import { validar } from '../src/datos/validar';
import { compra } from './fabrica';

const HOY = '2026-12-23';
const claves = (c: ReturnType<typeof compra>, precio = '') => Object.keys(validar(c, { [c.productos[0].id]: precio }, HOY)).map((k) => k.split('.').pop());

it('una compra normal no da errores', () => expect(claves(compra(), '12,50')).toEqual([]));
it('pide lo imprescindible', () => expect(claves(compra({ tienda: ' ', fecha: '' }, { nombre: '' }), 'x')).toEqual(['tienda', 'fecha', 'nombre', 'precio']));
it('rechaza fechas imposibles', () => {
  expect(claves(compra({ fecha: '2026-12-24' }))).toEqual(['fecha']);
  expect(claves(compra({}, { entrega: '2026-12-14' }))).toEqual(['entrega']);
});
it('rechaza plazos sin número y tarjetas en las notas', () => {
  const condiciones = { ...compra().condiciones, devolucion: { tipo: 'dias', dias: 0, desde: 'compra' } as const, garantiaMeses: 1.5 };
  expect(claves(compra({ condiciones }, { notas: '4111111111111111', comercial: { meses: 0, quien: '' } }))).toEqual(['devolucion', 'garantiaMeses', 'comercial', 'notas']);
});
