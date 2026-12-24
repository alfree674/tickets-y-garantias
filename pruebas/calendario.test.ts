import { describe, expect, it } from 'vitest';
import { enlaceGoogle, hacerIcs, vencimientos } from '../src/datos/calendario';
import { reparacionVacia } from '../src/datos/modelo';
import { compra } from './fabrica';

const HOY = '2026-12-23';
const online = (x = {}, p = {}) => compra({ canal: 'online', rev: 4, ...x }, { id: 'p1', entrega: '2026-12-15', ...p });
const ics = (...c: Parameters<typeof vencimientos>) => hacerIcs(vencimientos(...c), HOY, new Date('2026-12-23T10:00:00.123Z'));
/** Deshace los cortes de renglón, como haría un calendario. */
const seguido = (s: string) => s.replace(/\r\n /g, '');
const dias = (s: string) => [...s.matchAll(/DTSTART;VALUE=DATE:(\d+)/g)].map((m) => m[1]);

describe('vencimientos', () => {
  it('devolución y garantía, por fecha', () => {
    expect(vencimientos([online()], HOY).map((v) => [v.que, v.fecha])).toEqual([['devolucion', '2026-12-29'], ['garantia', '2029-12-15']]);
  });
  it('el último día todavía sale y al siguiente ya no', () => {
    expect(vencimientos([online()], '2026-12-29')).toHaveLength(2);
    expect(vencimientos([online()], '2026-12-30').map((v) => v.que)).toEqual(['garantia']);
  });
  it('sin lo devuelto, lo vendido ni lo que no tiene fecha', () => {
    expect(vencimientos([online({}, { salida: { tipo: 'vendido', fecha: HOY } })], HOY)).toEqual([]);
    expect(vencimientos([compra({ vendedor: 'particular' })], HOY)).toEqual([]);
  });
  it('usa la fecha corregida a mano', () => {
    expect(vencimientos([online({}, { correcciones: { devolucion: '2026-12-26', garantia: null } })], HOY)[0].fecha).toBe('2026-12-26');
  });
  it('avisa de que la garantía está en pausa', () => {
    const [, g] = vencimientos([online({}, { reparaciones: [reparacionVacia('2026-12-20')] })], HOY);
    expect(g.detalle).toContain('la fecha se alargará');
  });
  it('se puede pedir un solo producto', () => {
    const c = compra({}, { id: 'a' }, { id: 'b' });
    expect(vencimientos([c], HOY, 'b').map((v) => v.uid)).toEqual(['b-garantia']);
  });
});

describe('archivo .ics', () => {
  it('avisa 3 días antes de la devolución, 30 antes de la garantía y el último día', () => {
    expect(dias(ics([online()], HOY))).toEqual(['20261226', '20261229', '20291115', '20291215']);
  });
  it('no pone avisos previos que ya han pasado o son hoy', () => {
    expect(dias(ics([online({}, { entrega: '2026-12-12' })], HOY))[0]).toBe('20261226');
  });
  it('día entero: acaba al día siguiente, también en fin de año', () => {
    const s = ics([online({}, { correcciones: { devolucion: '2026-12-31', garantia: null } })], HOY);
    expect(s).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
  });
  it('identificadores fijos y número de cambio, para no duplicar al repetir', () => {
    const s = ics([online()], HOY);
    expect([...s.matchAll(/UID:(.+)\r/g)].map((m) => m[1])).toEqual(['p1-devolucion-antes', 'p1-devolucion', 'p1-garantia-antes', 'p1-garantia'].map((x) => `${x}@archivo-compras`));
    expect(s).toContain('SEQUENCE:4');
    expect(s).toContain('DTSTAMP:20261223T100000Z');
  });
  it('escapa los signos especiales y no deja colar renglones', () => {
    const s = seguido(ics([online({ tienda: 'Uno; dos' }, { nombre: 'Mesa, 2 \\ m\nEND:VCALENDAR' })], HOY));
    expect(s).toContain('SUMMARY:Último día para devolver: Mesa\\, 2 \\\\ m\\nEND:VCALENDAR');
    expect(s).toContain('Uno\\; dos');
    expect(s.match(/^END:VCALENDAR/gm)).toHaveLength(1);
  });
  it('renglones de 75 bytes como mucho, sin romper letras', () => {
    const nombre = 'Cañón de añil 🛋️ '.repeat(12).trim();
    const s = ics([online({}, { nombre })], HOY);
    for (const r of s.split('\r\n')) expect(Buffer.byteLength(r)).toBeLessThanOrEqual(75);
    expect(seguido(s)).toContain(nombre);
    expect(s.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });
});

it('enlace de Google con el día entero', () => {
  const q = new URL(enlaceGoogle(vencimientos([online({}, { nombre: 'Mesa & silla' })], HOY)[0])).searchParams;
  expect(q.get('dates')).toBe('20261229/20261230');
  expect(q.get('text')).toBe('Último día para devolver: Mesa & silla');
});
