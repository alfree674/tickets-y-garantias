/**
 * Corrige los nombres leídos con lo que ha enseñado el usuario y con las palabras de `vocabulario.json`,
 * y dice qué palabras no están claras. Solo cambia una palabra si hay una única candidata muy parecida.
 */
import { claveDe, comparable, partes, sinCantidad, type Aprendido } from '../datos/aprendido';
import type { Compra } from '../datos/modelo';
import { normalizar, pareceTarjeta } from '../datos/texto';
import { distancia } from './lineas';
import tiendas from './tiendas.json';
import vocabulario from './vocabulario.json';

export interface Nombre {
  nombre: string;
  /** Palabras que no se reconocen: están mal leídas o son un nombre raro. */
  dudas: string[];
}

// ---------- Qué palabras existen ----------

/** Palabra sin acentos ni mayúsculas → cómo se escribe. */
const candidatas = new Map<string, string>();
const conocidas = new Set(normalizar(`${vocabulario.abreviaturas} ${vocabulario.corrientes}`).split(' '));
/** Marcas de una sola palabra, con sus mayúsculas. */
const marcas = new Map<string, string>();
/** Marcas de varias: solo toman sus mayúsculas si están enteras. */
const marcasLargas: [RegExp, string][] = [];
/** Principios de palabra: en los tickets se cortan, «mayones», «mantequi». */
const principios = new Set<string>();

for (const texto of Object.values(vocabulario.palabras)) {
  for (const p of texto.split(' ')) {
    const plural = /z$/.test(p) ? `${p.slice(0, -1)}ces` : /[aeiouáéó]$/.test(p) ? `${p}s` : /[^s]$/.test(p) ? `${p}es` : p;
    for (const x of [p, plural]) if (!candidatas.has(normalizar(x))) candidatas.set(normalizar(x), x === plural && /[íóáéú]n(?=es$)/.test(x) ? sinTilde(x) : x);
  }
}
for (const m of Object.values(vocabulario.marcas).flat()) {
  const trozos = m.split(/[^\p{L}\d]+/u).filter(Boolean);
  if (trozos.length === 1) marcas.set(normalizar(m), m);
  else marcasLargas.push([new RegExp(`(?<![\\p{L}\\d])${trozos.map((t) => normalizar(t)).join("[\\s\\-'’&]*")}(?![\\p{L}\\d])`, 'gu'), m]);
  for (const t of trozos) if (t.length > 2 && !candidatas.has(normalizar(t))) candidatas.set(normalizar(t), t);
}
for (const p of candidatas.keys()) {
  conocidas.add(p);
  // «blanco» y «blanca», «fresco» y «frescas»: cambiar el género no es corregir.
  if (/[ao]s?$/.test(p)) conocidas.add(p.replace(/[ao](?=s?$)/, (l) => (l === 'a' ? 'o' : 'a')));
  for (let n = 4; n < p.length; n++) principios.add(p.slice(0, n));
}

/** «jamón» → «jamones». */
function sinTilde(t: string) {
  return t.replace(/[íóáéú](?=nes$)/, (l) => normalizar(l));
}

export const seConoce = (palabra: string) => conocidas.has(normalizar(palabra));

/** Palabras de cuatro letras o más que siempre llevan tilde o eñe. En mayúsculas los tickets se la suelen comer. */
const tildes = new Map([...candidatas].filter(([k, p]) => k.length > 3 && p.toLowerCase() !== k && !marcas.has(k)));
for (const texto of Object.values(vocabulario.palabras)) for (const p of texto.split(' ')) for (const x of [p, `${p}s`]) if (normalizar(x) === x) tildes.delete(x);

// ---------- Parecido ----------

/** Letras que el lector confunde entre sí. Cambiar una por otra cuenta la mitad. */
const PARECIDAS = ['il1tjfr', 'o0udqc', 'ceo', 'nmhru', 'vuyw', 's5', '8b3', 'g96q', 'z2', 'pf', 'kxh', 'a4', 'bh'];
const PARES = new Set(PARECIDAS.flatMap((g) => [...g].flatMap((a) => [...g].map((b) => a.charCodeAt(0) * 128 + b.charCodeAt(0)))));
const TABLA = Uint8Array.from({ length: 128 * 128 }, (_, i) => Number(PARES.has(i)));

function lejos(a: string, b: string, tope: number): number {
  if (Math.abs(a.length - b.length) > tope) return Infinity;
  let previa: number[] = [];
  let antes = 0;
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j++) {
      const cambio = a[i - 1] === b[j - 1] ? 0 : TABLA[a.charCodeAt(i - 1) * 128 + b.charCodeAt(j - 1)] ? 0.5 : 1;
      nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + cambio);
      // «rn» por «m», y al revés.
      if (j > 1 && a[i - 1] === 'm' && b[j - 2] === 'r' && b[j - 1] === 'n') nueva[j] = Math.min(nueva[j], fila[j - 2] + 0.5);
      if (i > 1 && b[j - 1] === 'm' && a[i - 2] === 'r' && a[i - 1] === 'n') nueva[j] = Math.min(nueva[j], previa[j - 1] + 0.5);
      if (nueva[j] < menor) menor = nueva[j];
    }
    // Ya no puede acercarse: se deja, que hay miles por mirar.
    if (menor > tope && antes > tope) return Infinity;
    antes = menor;
    previa = fila;
    fila = nueva;
  }
  return fila[b.length];
}

/** Cuánto puede cambiar una palabra. En las cortas casi cualquier cambio da otra palabra. Si se leyó bien, menos. */
const tope = (letras: number, mal: boolean) => (letras < 5 ? 0 : letras < 6 ? 0.5 : letras < 8 ? (mal ? 1 : 0.5) : mal ? 1.5 : 1);

function buscar(palabra: string, lista: Iterable<string>, mal: boolean): string | null {
  const max = tope(palabra.length, mal);
  if (!max) return null;
  let mejor: string | null = null;
  let d = Infinity;
  let segunda = Infinity;
  for (const c of lista) {
    const x = lejos(palabra, c, max + 0.5);
    if (x < d) [mejor, d, segunda] = [c, x, d];
    else if (x < segunda) segunda = x;
  }
  // Si dos se parecen casi igual, elegir sería adivinar.
  return d <= max && segunda - d >= 0.5 ? mejor : null;
}

// ---------- Corregir ----------

const PALABRA = /[\p{L}\d]+/gu;
/** Medidas y modelos: 330ml, X200, A5. */
const conCifras = (t: string) => /\d/.test(t);

function comoEstaba(nueva: string, vieja: string): string {
  if (vieja.length > 1 && vieja === vieja.toUpperCase()) return nueva.toUpperCase();
  return /^\p{Lu}/u.test(vieja) ? nueva.charAt(0).toUpperCase() + nueva.slice(1) : nueva;
}

export interface Saber {
  aprendido?: Aprendido;
  /** Cuánto se fía el lector de esa palabra, de 0 a 100. */
  confianza?(palabra: string): number;
  /** El texto viene de un PDF y es exacto: solo se aplica lo que ha enseñado el usuario. */
  exacto?: boolean;
}

/**
 * El lector lleva dentro un diccionario de español: solo llega a esta confianza con palabras que están en él.
 * Con esas no se toca nada, aunque aquí no se conozcan. Las que no conoce nadie se marcan como dudosas:
 * un nombre mal leído llega a 91 y uno raro bien leído no pasa de 93, así que más fino no se puede.
 */
const EXISTE = 95;
/** Por debajo de esto se ha leído mal seguro: se admite un cambio mayor. */
const MALA = 80;

/** Lo que enseñó el usuario para un nombre entero. */
function entero(tipo: 'producto' | 'tienda', leido: string, aprendido: Aprendido): string | null {
  const exacta = aprendido[claveDe(tipo, leido)];
  if (exacta) return exacta.bien;
  // El mismo nombre se lee cada vez un poco distinto.
  const t = comparable(leido);
  if (t.length < 8) return null;
  let mejor: string | null = null;
  let d = Math.floor(t.length * (tipo === 'tienda' ? 0.2 : 0.12)) + 1;
  for (const [k, e] of Object.entries(aprendido)) {
    const p = partes(k);
    // Con otra cifra es otro producto: «Taladro 18 V» y «Taladro 12 V».
    if (p.tipo !== tipo || !e.bien || p.leido.replace(/\D/g, '') !== t.replace(/\D/g, '')) continue;
    const x = distancia(t, p.leido);
    if (x < d) [mejor, d] = [e.bien, x];
  }
  return mejor;
}

export const corregirTienda = (leida: string, aprendido: Aprendido = {}) => entero('tienda', leida, aprendido);

export function corregirNombre(leido: string, saber: Saber = {}): Nombre {
  const { aprendido = {}, confianza = () => 90, exacto = false } = saber;
  const [nombre, cantidad] = sinCantidad(leido);
  const sabido = entero('producto', nombre, aprendido);
  if (sabido) return { nombre: sabido + cantidad, dudas: [] };

  // Lo que ha escrito el usuario también existe, aunque no esté en la lista.
  const suyas = new Map(Object.entries(aprendido).filter(([k, e]) => k.startsWith('palabra:') && e.bien).map(([, e]) => [comparable(e.bien!), e.bien!]));
  const dudas: string[] = [];
  let r = nombre.replace(PALABRA, (p) => {
    const k = normalizar(p);
    const suya = aprendido[`palabra:${k}`]?.bien;
    if (suya) return comparable(suya) === k ? p : comoEstaba(suya, p);
    if (!exacto && tildes.has(k) && p !== p.toUpperCase()) return comoEstaba(tildes.get(k)!, p);
    if (exacto || k.length < 4 || conocidas.has(k) || suyas.has(k) || principios.has(k) || confianza(p) >= EXISTE) return p;
    // Con cifras puede ser un modelo. Solo se cambia si al quitarlas sale una palabra exacta: «C0CA».
    if (conCifras(p)) {
      const letras = k.replace(/0/g, 'o').replace(/1/g, 'i').replace(/5/g, 's').replace(/8/g, 'b');
      return /^\d|\d\d/.test(p) || !candidatas.has(letras) ? p : comoEstaba(candidatas.get(letras)!, p.replace(/\d/g, ''));
    }
    const mal = confianza(p) < MALA;
    const c = buscar(k, suyas.keys(), mal) ?? buscar(k, candidatas.keys(), mal);
    if (c) return comoEstaba(suyas.get(c) ?? candidatas.get(c)!, p);
    dudas.push(p);
    return p;
  });
  if (!exacto) {
    // Un signo raro en medio de una palabra es una letra que no se ha entendido: «E?7».
    dudas.push(...(r.match(/[^\s]*[?|~{}\\^=<>][^\s]*/g) ?? []));
    r = conMarcas(r);
  }
  return { nombre: r + cantidad, dudas };
}

/** Pone las mayúsculas de las marcas: «lampara philips» → «lampara Philips». */
function conMarcas(t: string): string {
  let r = t.replace(PALABRA, (p) => (p === p.toUpperCase() ? p : (marcas.get(normalizar(p)) ?? p)));
  for (const [re, m] of marcasLargas) {
    // Sin acentos el texto mide lo mismo, así que las posiciones valen.
    const plano = [...r].map((l) => normalizar(l) || l).join('');
    if (plano.length !== r.length) continue;
    for (const x of [...plano.matchAll(re)].reverse()) {
      const viejo = r.slice(x.index, x.index + x[0].length);
      if (viejo !== viejo.toUpperCase()) r = r.slice(0, x.index) + m + r.slice(x.index + x[0].length);
    }
  }
  return r;
}

// ---------- Aprender ----------

/** Lo que se leyó de un ticket y lo que se puso en la compra, para comparar al guardar. */
export interface Leido {
  tienda: { cruda: string; puesta: string } | null;
  /** Por id de producto. */
  productos: Record<string, { crudo: string; puesto: string; dudas: string[] }>;
}

const seParecenAlgo = (a: string, b: string) => distancia(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) * 0.4));

/** Qué enseña cambiar un nombre por otro. Nada si no es una corrección de lectura. */
export function queEnsena(crudo: string, puesto: string, bien: string): [string, string][] {
  const [leido] = sinCantidad(crudo);
  const [nuevo] = sinCantidad(bien.trim());
  if (!nuevo || nuevo.length > 120 || pareceTarjeta(nuevo) || comparable(nuevo) === comparable(puesto)) return [];
  const a = leido.match(PALABRA) ?? [];
  const b = nuevo.match(PALABRA) ?? [];
  if (a.length && a.length === b.length) {
    const distintas = a.map((p, i) => [p, b[i]] as const).filter(([x, y]) => normalizar(x) !== normalizar(y));
    // Se deshizo lo que había puesto la app: esas palabras estaban bien.
    if (!distintas.length) {
      const c = sinCantidad(puesto)[0].match(PALABRA) ?? [];
      const cambiadas = a.map((p, i) => [p, c[i] ?? ''] as const).filter(([x, y]) => normalizar(x) !== normalizar(y));
      if (a.length !== c.length || !cambiadas.every(([x, y]) => seParecenAlgo(normalizar(x), normalizar(y)))) return [[claveDe('producto', leido), nuevo]];
      return cambiadas.map(([p]) => [claveDe('palabra', p), p]);
    }
    if (distintas.every(([x, y]) => x.length > 2 && y.length > 2 && !seConoce(x) && !/^\d+$/.test(x) && seParecenAlgo(normalizar(x), normalizar(y)))) return distintas.map(([x, y]) => [claveDe('palabra', x), y]);
  }
  // Añadir un detalle al nombre no es corregirlo: el próximo puede ser otro.
  if (comparable(nuevo).includes(comparable(leido)) || comparable(leido).length < 4) return [];
  return [[claveDe('producto', leido), nuevo]];
}

/** Lo que enseña una compra que se va a guardar. `antes` es cómo estaba, si se está editando. */
export function aprenderDe(leido: Leido, antes: Compra | undefined, c: Compra, ahora = new Date().toISOString()): Aprendido {
  if (c.prueba) return {};
  const sale: [string, string][] = [];
  const tienda = c.tienda.trim();
  const l = leido.tienda ?? (antes?.ticket.length ? { cruda: antes.tienda, puesta: antes.tienda } : null);
  if (l && c.vendedor === 'profesional' && tienda && comparable(l.cruda).length >= 3 && comparable(tienda) !== comparable(l.puesta) && !esTiendaConocida(l.cruda) && !pareceTarjeta(tienda)) sale.push([claveDe('tienda', l.cruda), tienda]);
  for (const p of c.productos) {
    const x = leido.productos[p.id];
    if (x) sale.push(...queEnsena(x.crudo, x.puesto, p.nombre));
    else {
      // Al editar no se sabe si el nombre se leyó o se escribió: solo cuentan las letras corregidas.
      const viejo = antes?.ticket.length ? antes.productos.find((y) => y.id === p.id)?.nombre : undefined;
      if (viejo) sale.push(...queEnsena(viejo, viejo, p.nombre).filter(([k]) => k.startsWith('palabra:')));
    }
  }
  return Object.fromEntries(sale.map(([k, bien]) => [k, { bien, cuando: ahora }]));
}

const nombresDeTiendas = new Set(tiendas.tiendas.map((t) => comparable(t.nombre)));
/** Una cadena conocida no se cambia por otro nombre: afectaría a todos sus tickets. */
const esTiendaConocida = (t: string) => nombresDeTiendas.has(comparable(t));
