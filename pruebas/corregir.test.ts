import { describe, expect, it } from 'vitest';
import { claveDe, juntar, leerAprendido, type Aprendido } from '../src/datos/aprendido';
import { aplicar, eleccionInicial } from '../src/lectura/aplicar';
import { aprenderDe, corregirNombre, queEnsena, type Leido } from '../src/lectura/corregir';
import { interpretar } from '../src/lectura/interpretar';
import type { Linea } from '../src/lectura/lineas';
import { compra } from './fabrica';

const con = (n: number) => ({ confianza: () => n });
const nombre = (t: string, n = 90) => corregirNombre(t, con(n)).nombre;
const sabe = (x: Record<string, string>): Aprendido => Object.fromEntries(Object.entries(x).map(([k, bien]) => [k, { bien, cuando: '2026-12-01T00:00:00.000Z' }]));
const nada: Leido = { tienda: null, productos: {} };

describe('corregir con la lista', () => {
  it('marcas y palabras con alguna letra cambiada', () => {
    expect(nombre('Tercio cruzcanpo (2 unidades)')).toBe('Tercio Cruzcampo (2 unidades)');
    expect(nombre('Taladro b0sch')).toBe('Taladro Bosch');
    expect(nombre('Cervcza')).toBe('Cerveza');
    expect(nombre('Carne picada')).toBe('Carne picada');
    expect(nombre('Taladro makjta 18V')).toBe('Taladro Makita 18V');
  });
  it('pone las mayúsculas de las marcas y las tildes que el ticket no trae', () => {
    expect(nombre('Jamon iberico coca cola')).toBe('Jamón ibérico Coca-Cola');
    expect(nombre('Lampara philips')).toBe('Lámpara Philips');
  });
  it('no toca lo que ya existe, lo cortado, los modelos ni lo que se parece a dos', () => {
    for (const t of ['Conejo', 'Consejo', 'Blancas', 'Cervez', 'X200', 'LV8 A5 55W', 'Mesa', 'Pan', 'Fuente', 'Frente']) expect(nombre(t)).toBe(t);
    // El lector solo da esta seguridad a palabras de su diccionario.
    expect(nombre('Sartal', 96)).toBe('Sartal');
  });
  it('marca las palabras desconocidas que no se leen con seguridad', () => {
    expect(corregirNombre('Tapa xurrelo', con(60)).dudas).toEqual(['xurrelo']);
    expect(corregirNombre('Tapa xurrelo', con(96)).dudas).toEqual([]);
    expect(corregirNombre('Tapa de jamón', con(30)).dudas).toEqual([]);
    expect(corregirNombre('Bombilla E?7', con(96)).dudas).toEqual(['E?7']);
  });
  it('en un PDF el texto es exacto: solo cuenta lo aprendido', () => {
    expect(corregirNombre('Jamon cruzcanpo', { exacto: true })).toEqual({ nombre: 'Jamon cruzcanpo', dudas: [] });
    expect(corregirNombre('Jamon cruzcanpo', { exacto: true, aprendido: sabe({ 'palabra:cruzcanpo': 'Cruzcampo' }) }).nombre).toBe('Jamon Cruzcampo');
  });
});

describe('aprender', () => {
  const ensenar = (crudo: string, puesto: string, bien: string) => Object.fromEntries(queEnsena(crudo, puesto, bien));
  it('una palabra corregida sirve para cualquier producto', () => {
    const x = ensenar('Tapa xurrelo (2 unidades)', 'Tapa xurrelo (2 unidades)', 'Tapa churrelo (2 unidades)');
    expect(x).toEqual({ 'palabra:xurrelo': 'churrelo' });
    expect(corregirNombre('Media xurrelo', { aprendido: sabe(x), ...con(60) })).toEqual({ nombre: 'Media churrelo', dudas: [] });
    // Y lo que ha escrito pasa a ser una palabra conocida.
    expect(corregirNombre('Media churreio', { aprendido: sabe(x), ...con(60) })).toEqual({ nombre: 'Media churrelo', dudas: [] });
  });
  it('un nombre cambiado entero solo vale para ese nombre', () => {
    const x = ensenar('TV 55 QNED', 'TV 55 QNED', 'Tele del salón');
    expect(x).toEqual({ 'producto:tv 55 qned': 'Tele del salón' });
    expect(nombreCon('TV 55 QNED', x)).toBe('Tele del salón');
    expect(nombreCon('TV 65 QNED', x)).toBe('TV 65 QNED');
  });
  const nombreCon = (t: string, x: Record<string, string>) => corregirNombre(t, { aprendido: sabe(x), ...con(90) }).nombre;
  it('no aprende de añadir un detalle, cambiar mayúsculas ni escribir una tarjeta', () => {
    expect(ensenar('Taladro', 'Taladro', 'Taladro de papá')).toEqual({});
    expect(ensenar('Tapa', 'Tapa', 'TAPA')).toEqual({});
    expect(ensenar('Mesa nido', 'Mesa nido', '4111 1111 1111 1111')).toEqual({});
  });
  it('una palabra corriente no se cambia en todos los productos', () => {
    expect(ensenar('Mesa blanca', 'Mesa blanca', 'Misa blanca')).toEqual({ 'producto:mesa blanca': 'Misa blanca' });
  });
  it('si se deshace una corrección, no vuelve a salir', () => {
    const x = ensenar('Tercio cruzcanpo', 'Tercio Cruzcampo', 'Tercio cruzcanpo');
    expect(nombreCon('Tercio cruzcanpo', x)).toBe('Tercio cruzcanpo');
    const y = ensenar('Mesa nido', 'Regalo para Ana', 'Mesa nido');
    expect(nombreCon('Mesa nido', { ...y })).toBe('Mesa nido');
    expect(y).toEqual({ 'producto:mesa nido': 'Mesa nido' });
  });
  it('de la lectura a la compra, y de la compra a la siguiente lectura', () => {
    const lineas: Linea[] = ['BAR INVENTADO RESTAURACION S.L.', '05/12/2026', 'TERCIO CRUZCANPO 2,50', 'TAPA XURRELO 3,00', 'TOTAL 5,50'].map((texto) => ({ texto, confianza: 80, palabras: texto.split(' ').map((t) => ({ texto: t, confianza: 80 })) }));
    const leer = (aprendido: Aprendido = {}) => interpretar(lineas, { hoy: '2026-12-23', aprendido });
    const l = leer();
    expect(l.productos.map((p) => [p.nombre, p.crudo, p.dudoso])).toEqual([['Tercio Cruzcampo', 'Tercio cruzcanpo', false], ['Tapa xurrelo', undefined, true]]);
    const vacia = compra({ tienda: '' }, { nombre: '' });
    const { compra: c, leido } = aplicar(l, eleccionInicial(l, vacia, false), vacia);
    expect(aprenderDe(leido, undefined, { ...c, tienda: c.tienda })).toEqual({});
    c.tienda = 'La Taberna';
    c.productos[1].nombre = 'Tapa churrelo';
    const x = aprenderDe(leido, undefined, c, '2026-12-23T10:00:00.000Z');
    expect(x).toEqual({ 'tienda:bar inventado restauracion': { bien: 'La Taberna', cuando: '2026-12-23T10:00:00.000Z' }, 'palabra:xurrelo': { bien: 'churrelo', cuando: '2026-12-23T10:00:00.000Z' } });
    const otra = leer(x);
    expect(otra.tienda).toEqual({ valor: 'La Taberna', dudoso: false, crudo: 'Bar Inventado Restauracion' });
    expect(otra.productos[1]).toMatchObject({ nombre: 'Tapa churrelo', crudo: 'Tapa xurrelo', dudoso: false });
    // Las compras de prueba no enseñan nada.
    expect(aprenderDe(leido, undefined, { ...c, prueba: true })).toEqual({});
  });
  it('también al editar una compra con ticket, si solo cambian unas letras', () => {
    const antes = compra({ ticket: ['t'], tienda: 'Bar X' }, { id: 'p', nombre: 'Tapa xurrelo' }, { id: 'q', nombre: 'Silla' });
    const c = structuredClone(antes);
    c.productos[0].nombre = 'Tapa churrelo';
    c.productos[1].nombre = 'Regalo de Ana';
    expect(Object.keys(aprenderDe(nada, antes, c))).toEqual(['palabra:xurrelo']);
    expect(aprenderDe(nada, { ...antes, ticket: [] }, c)).toEqual({});
  });
  it('una cadena conocida no cambia de nombre para siempre', () => {
    const l: Leido = { tienda: { cruda: 'Carrefour', puesta: 'Carrefour' }, productos: {} };
    expect(aprenderDe(l, undefined, compra({ tienda: 'Carrefour Express' }))).toEqual({});
  });
});

describe('guardar lo aprendido', () => {
  it('juntar da lo mismo en cualquier orden, y gana lo último', () => {
    const a: Aprendido = { 'palabra:x': { bien: 'uno', cuando: '2026-01-01T00:00:00.000Z' }, 'palabra:y': { bien: 'y', cuando: '2026-01-01T00:00:00.000Z' } };
    const b: Aprendido = { 'palabra:x': { bien: null, cuando: '2026-01-02T00:00:00.000Z' } };
    expect(juntar(a, b)).toEqual(juntar(b, a));
    expect(juntar(a, b)['palabra:x'].bien).toBeNull();
  });
  it('salta lo que no tiene la forma esperada', () => {
    expect(leerAprendido('hola')).toBeNull();
    const bien = { bien: 'Sí', cuando: '2026-01-01T00:00:00.000Z' };
    expect(leerAprendido({ [claveDe('palabra', 'Si')]: bien, 'otra:x': bien, 'palabra:y': { bien: 3, cuando: bien.cuando }, 'palabra:z': { bien: '4111 1111 1111 1111', cuando: bien.cuando } })).toEqual({ 'palabra:si': bien });
  });
});
