/**
 * Entiende lo que publica el BOE y lo compara con el texto revisado.
 * Si algo no tiene la forma esperada, lanza un error: es mejor avisar de que
 * la comprobación ha fallado que decir que no hay cambios sin haberlo visto.
 */
import { createHash } from 'node:crypto';

export interface Vigilado {
  norma: string;
  tramos: { desde: string; hasta: string; que: string }[];
  directivas: { id: string; nombre: string }[];
}

export interface Articulo {
  id: string;
  titulo: string;
  /** Una por redacción: "fecha de vigencia, norma que la trae". */
  versiones: string[];
  caduca: string | null;
  /** Párrafos de la última redacción, aunque todavía no esté en vigor. */
  texto: string[];
}

export interface Foto {
  /** Vacío si la ley sigue vigente. */
  derogacion: string;
  articulos: Articulo[];
  /** Normas españolas que incorporan cada directiva, según el BOE. */
  directivas: { id: string; incorporadaPor: string[] }[];
}

export interface Cambio {
  id: string;
  titulo: string;
  resumen: string;
  /** Renglones que empiezan por "+", "-" o espacio. */
  diferencia: string[];
}

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const plano = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (todo, e: string) =>
      e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTIDADES[e] ?? todo))
    .replace(/\s+/g, ' ')
    .trim();

function atributos(etiqueta: string): Record<string, string> {
  return Object.fromEntries([...etiqueta.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], plano(m[2])]));
}

function articulo(id: string, atrs: Record<string, string>, dentro: string): Articulo {
  const versiones = [...dentro.matchAll(/<version\b([^>]*)>([\s\S]*?)<\/version>/g)].map((m) => {
    const a = atributos(m[1]);
    if (!/^\d{8}$/.test(a.fecha_vigencia ?? '') || !a.id_norma) throw new Error(`Redacción sin fecha o sin norma en ${id}.`);
    return { vigencia: a.fecha_vigencia, norma: a.id_norma, cuerpo: m[2] };
  });
  const ultima = versiones.at(-1);
  if (!ultima) throw new Error(`El artículo ${id} ha llegado sin texto.`);
  // Las notas del BOE van en <blockquote> y cambian sin que cambie la ley.
  const cuerpo = ultima.cuerpo.replace(/<blockquote\b[\s\S]*?<\/blockquote>/g, '');
  const texto = [...cuerpo.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plano(m[1])).filter(Boolean);
  if (!texto.length) throw new Error(`El artículo ${id} ha llegado vacío.`);
  return {
    id,
    titulo: atrs.titulo || id,
    versiones: versiones.map((v) => `${v.vigencia}, ${v.norma}`),
    caduca: atrs.fecha_caducidad ?? null,
    texto,
  };
}

export function leerArticulos(xml: string, tramos: Vigilado['tramos']): Articulo[] {
  if (!/<code>200<\/code>/.test(xml) || !/<\/response>\s*$/.test(xml)) throw new Error('El texto de la ley ha llegado incompleto.');
  const bloques = [...xml.matchAll(/<bloque\b([^>]*)>([\s\S]*?)<\/bloque>/g)].map((m) => ({ a: atributos(m[1]), dentro: m[2] }));
  return tramos.flatMap(({ desde, hasta }) => {
    const i = bloques.findIndex((b) => b.a.id === desde);
    const f = bloques.findIndex((b) => b.a.id === hasta);
    if (i < 0 || f <= i) throw new Error(`No se encuentra el tramo de ${desde} a ${hasta}: el BOE ha cambiado cómo ordena la ley.`);
    return bloques.slice(i, f).filter((b) => b.a.tipo !== 'encabezado').map((b) => articulo(b.a.id, b.a, b.dentro));
  });
}

export function leerDerogacion(xml: string): string {
  const v = (n: string) => {
    const m = xml.match(new RegExp(`<${n}>([^<]*)</${n}>`));
    if (!m) throw new Error(`Los datos de la ley no traen «${n}».`);
    return m[1].trim();
  };
  const avisos = [];
  if (v('estatus_derogacion') !== 'N') avisos.push('derogada');
  if (v('estatus_anulacion') !== 'N') avisos.push('anulada');
  if (v('vigencia_agotada') !== 'N') avisos.push('sin vigencia');
  return avisos.join(', ');
}

/** Normas españolas que incorporan una directiva, sacadas de su página en el BOE. */
export function leerDirectiva(html: string, id: string): string[] {
  const i = html.lastIndexOf('Referencias posteriores');
  if (i < 0 || !html.includes(id)) throw new Error(`La página de la directiva ${id} no tiene el apartado de referencias.`);
  const normas = new Set<string>();
  for (const [renglon] of html.slice(i).matchAll(/<li\b[^>]*>(?:(?!<li\b)[\s\S])*?<\/li>/g)) {
    const t = plano(renglon);
    if (!/TRANSPONE/i.test(t)) continue;
    for (const [n] of t.matchAll(/BOE-A-\d{4}-\d+/g)) normas.add(n);
  }
  return [...normas].sort();
}

export const huella = (f: Foto) => createHash('sha256').update(JSON.stringify([f.derogacion, f.articulos, f.directivas])).digest('hex').slice(0, 10);

/** Diferencia por párrafos, sin repetir los que siguen igual. */
export function diferencia(a: string[], b: string[]): string[] {
  const n = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = a[i] === b[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  const r: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
    else if (i < a.length && (j >= b.length || n[i + 1][j] >= n[i][j + 1])) r.push(`- ${a[i++]}`);
    else r.push(`+ ${b[j++]}`);
  }
  return r;
}

const fecha = (f: string) => `${Number(f.slice(6))}/${Number(f.slice(4, 6))}/${f.slice(0, 4)}`;
const version = (v: string) => {
  const [f, norma] = v.split(', ');
  return `redacción de ${norma}, en vigor desde el ${fecha(f)}`;
};

export function comparar(antes: Foto, ahora: Foto, vigilado: Vigilado): Cambio[] {
  const cambios: Cambio[] = [];
  if (antes.derogacion !== ahora.derogacion)
    cambios.push({ id: 'norma', titulo: 'La ley entera', resumen: ahora.derogacion ? `El BOE la da por ${ahora.derogacion}.` : 'El BOE vuelve a darla por vigente.', diferencia: [] });
  for (const id of new Set([...antes.articulos, ...ahora.articulos].map((x) => x.id))) {
    const a = antes.articulos.find((x) => x.id === id);
    const b = ahora.articulos.find((x) => x.id === id);
    if (!b) cambios.push({ id, titulo: a!.titulo, resumen: 'Ya no aparece en la ley.', diferencia: a!.texto.map((t) => `- ${t}`) });
    else if (!a) cambios.push({ id, titulo: b.titulo, resumen: `Artículo nuevo: ${version(b.versiones.at(-1)!)}.`, diferencia: b.texto.map((t) => `+ ${t}`) });
    else if (JSON.stringify(a) !== JSON.stringify(b)) {
      const nuevas = b.versiones.filter((v) => !a.versiones.includes(v));
      const partes = nuevas.map(version);
      if (b.caduca !== a.caduca) partes.push(b.caduca ? `deja de aplicarse el ${fecha(b.caduca)}` : 'ya no tiene fecha de fin');
      const dif = diferencia(a.texto, b.texto);
      if (!partes.length) partes.push(dif.length ? 'el texto se ha corregido sin una redacción nueva' : 'han cambiado los datos del artículo, no el texto');
      const frase = partes.join('; ');
      cambios.push({ id, titulo: b.titulo, resumen: `${frase[0].toUpperCase()}${frase.slice(1)}.`, diferencia: dif });
    }
  }
  for (const d of vigilado.directivas) {
    const eran = antes.directivas.find((x) => x.id === d.id)?.incorporadaPor ?? [];
    const son = ahora.directivas.find((x) => x.id === d.id)?.incorporadaPor ?? [];
    const nuevas = son.filter((x) => !eran.includes(x));
    if (nuevas.length) cambios.push({ id: d.id, titulo: d.nombre, resumen: `España la ha incorporado con ${nuevas.join(', ')}.`, diferencia: [] });
    else if (eran.join() !== son.join()) cambios.push({ id: d.id, titulo: d.nombre, resumen: 'El BOE ha quitado una norma que la incorporaba.', diferencia: [] });
  }
  return cambios;
}
