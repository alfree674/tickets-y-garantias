import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leerVigilancia } from '../src/datos/vigilancia';
import { REGLAS_RECLAMAR } from '../src/reglas/reclamar';
import { REGLAS, reglasSinComprobar } from '../src/reglas/plazos';
import { comparar, diferencia, huella, leerArticulos, leerDerogacion, leerDirectiva, type Foto, type Vigilado } from '../vigilancia/boe';
import { GitHub } from '../vigilancia/github';
import { informe, marca } from '../vigilancia/informe';
import { leerReglas } from '../vigilancia/reglas';

const leer = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const version = (f: string, norma: string, ...ps: string[]) => `<version fecha_vigencia="${f}" id_norma="${norma}" fecha_publicacion="20200101">${ps.map((p) => `<p class="parrafo">${p}</p>`).join('')}<blockquote><p>Nota que cambia</p></blockquote></version>`;
const bloque = (id: string, dentro: string, extra = '') => `<bloque id="${id}" tipo="precepto"${extra} titulo="Artículo ${id.slice(1)}">${dentro}</bloque>`;
const ley = (...b: string[]) => `<response><status><code>200</code></status><data>${b.join('\n')}<bloque id="fin" tipo="encabezado" titulo="FIN"></bloque></data></response>`;
const TRAMO = [{ desde: 'a1', hasta: 'fin', que: '' }];
const V: Vigilado = { norma: 'BOE-A-2007-20555', tramos: TRAMO, directivas: [{ id: 'DOUE-L-1', nombre: 'Directiva X' }] };
const foto = (xml: string, x: Partial<Foto> = {}): Foto => ({ derogacion: '', articulos: leerArticulos(xml, TRAMO), directivas: [{ id: 'DOUE-L-1', incorporadaPor: [] }], ...x });

const uno = version('20220101', 'BOE-A-2021-1', 'Artículo 1. Plazo.', 'Tres años.');
const ANTES = foto(ley(bloque('a1', uno), bloque('a2', uno)));

describe('leer el BOE', () => {
  it('se queda con la última redacción, sin notas ni etiquetas', () => {
    const [a] = leerArticulos(ley(bloque('a1', uno + version('20270101', 'BOE-A-2026-2', 'Cuatro&#160;<a href="#">años</a> &amp; medio.'))), TRAMO);
    expect(a).toMatchObject({ titulo: 'Artículo 1', texto: ['Cuatro años & medio.'], versiones: ['20220101, BOE-A-2021-1', '20270101, BOE-A-2026-2'] });
  });
  it('falla si llega cortado, vacío o con otro orden, en vez de decir que no hay cambios', () => {
    const bien = ley(bloque('a1', uno));
    expect(() => leerArticulos(bien.slice(0, -5), TRAMO)).toThrow('incompleto');
    expect(() => leerArticulos(ley(bloque('a1', '')), TRAMO)).toThrow('sin texto');
    expect(() => leerArticulos(ley(bloque('a1', version('20220101', 'X'))), TRAMO)).toThrow('vacío');
    expect(() => leerArticulos(ley(bloque('a9', uno)), TRAMO)).toThrow('No se encuentra');
    expect(() => leerDerogacion('<metadatos></metadatos>')).toThrow('estatus_derogacion');
    expect(() => leerDirectiva('<html>Mantenimiento</html>', 'DOUE-L-1')).toThrow('referencias');
  });
  it('ve qué normas incorporan una directiva, y no otras referencias', () => {
    const li = (t: string) => `<li>${t}</li>`;
    const html = `DOUE-L-1 <ul>${li('SE TRANSPONE lo antiguo (Ref. BOE-A-1999-9)')}</ul> Referencias posteriores <ul>${li('CORRECCIÓN de errores (Ref. BOE-A-2020-1)')}${li('SE TRANSPONE parcialmente, por Ley 1/2027 (Ref. <a href="/x?id=BOE-A-2027-5">BOE-A-2027-5</a>)')}</ul>`;
    expect(leerDirectiva(html, 'DOUE-L-1')).toEqual(['BOE-A-2027-5']);
  });
});

describe('comparar', () => {
  const cambio = (ahora: Foto) => comparar(ANTES, ahora, V);
  it('no avisa si solo cambian las notas del BOE', () => {
    const igual = foto(ley(bloque('a1', uno.replace('Nota que cambia', 'Otra')), bloque('a2', uno)));
    expect(cambio(igual)).toEqual([]);
    expect(huella(igual)).toBe(huella(ANTES));
  });
  it('avisa de una redacción nueva aunque no esté en vigor', () => {
    const [c, ...resto] = cambio(foto(ley(bloque('a1', uno + version('20280101', 'BOE-A-2027-3', 'Artículo 1. Plazo.', 'Cuatro años.')), bloque('a2', uno))));
    expect(resto).toEqual([]);
    expect(c).toMatchObject({ id: 'a1', resumen: 'Redacción de BOE-A-2027-3, en vigor desde el 1/1/2028.', diferencia: ['- Tres años.', '+ Cuatro años.'] });
  });
  it('avisa de una corrección sin redacción nueva', () => {
    const c = cambio(foto(ley(bloque('a1', uno.replace('Tres', 'Cuatro')), bloque('a2', uno))));
    expect(c[0].resumen).toContain('corregido');
  });
  it('avisa de artículos nuevos, quitados o con fecha de fin', () => {
    expect(cambio(foto(ley(bloque('a1', uno), bloque('a1b', uno), bloque('a2', uno))))[0].resumen).toContain('Artículo nuevo');
    expect(cambio(foto(ley(bloque('a1', uno))))[0].resumen).toContain('Ya no aparece');
    expect(cambio(foto(ley(bloque('a1', uno, ' fecha_caducidad="20270601"'), bloque('a2', uno))))[0].resumen).toBe('Deja de aplicarse el 1/6/2027.');
  });
  it('avisa si se deroga la ley o se incorpora una directiva', () => {
    expect(cambio({ ...ANTES, derogacion: 'derogada' })[0].resumen).toContain('derogada');
    expect(cambio({ ...ANTES, directivas: [{ id: 'DOUE-L-1', incorporadaPor: ['BOE-A-2027-5'] }] })[0]).toMatchObject({ titulo: 'Directiva X', resumen: 'España la ha incorporado con BOE-A-2027-5.' });
  });
  it('la diferencia conserva el orden y no repite lo igual', () => {
    expect(diferencia(['a', 'b', 'c'], ['a', 'x', 'c', 'd'])).toEqual(['- b', '+ x', '+ d']);
  });
});

describe('texto revisado que se guarda en el repositorio', () => {
  const f: Foto = leer('../vigilancia/referencia.json');
  const v: Vigilado = leer('../vigilancia/vigilado.json');
  it('incluye los artículos de los que sale cada regla', () => {
    for (const r of [...REGLAS, ...REGLAS_RECLAMAR]) {
      expect(r.articulos.length).toBeGreaterThan(0);
      for (const a of r.articulos) expect(f.articulos.map((x) => x.id)).toContain(a);
      expect(r.fuente).toContain(v.norma);
    }
  });
  it('los plazos de las reglas aprobadas son los del texto', () => {
    const t = (id: string) => f.articulos.find((x) => x.id === id)!.texto.join(' ');
    expect(t('a120')).toContain('tres años desde la entrega en el caso de bienes o de dos años en el caso de contenidos o servicios digitales');
    expect(t('a120')).toContain('no podrá ser inferior a un año desde la entrega');
    expect(t('a102')).toContain('catorce días naturales');
    expect(t('a21')).toContain('en el plazo máximo de quince días desde la presentación de la reclamación');
    expect(t('a107')).toContain('antes de que hayan transcurrido 14 días naturales');
    expect(t('a121')).toContain('en los dos años siguientes a la entrega del bien o en el año siguiente al suministro');
    expect(t('a122')).toContain('Durante el año posterior a la entrega del bien');
    expect(t('a124')).toContain('cinco años desde la manifestación');
  });
});

describe('incidencia', () => {
  const cambios = [{ id: 'a120', titulo: 'Artículo 120', resumen: 'Redacción de BOE-A-2027-3, en vigor desde el 1/1/2028.', diferencia: ['- Tres', '+ Cuatro'] }];
  it('dice qué reglas toca, qué cambia y el código para cerrarla', () => {
    const t = informe(cambios, 'abc123', leerReglas(), V.norma, 'https://flujo');
    expect(t).toContain('Garantía de producto nuevo: 36 meses');
    expect(t).not.toContain('Devolución de compras a distancia');
    expect(t).not.toContain('antes de 2022');
    expect(t).toContain('[BOE-A-2027-3](https://www.boe.es/buscar/doc.php?id=BOE-A-2027-3)');
    expect(t).toContain('```diff\n- Tres\n+ Cuatro\n```');
    expect(t).toContain('`abc123`');
    expect(t).toContain(marca('abc123'));
  });
  it('cabe en GitHub aunque cambie todo', () => {
    const muchos = Array.from({ length: 60 }, () => ({ ...cambios[0], diferencia: ['+ '.padEnd(9000, 'x')] }));
    const t = informe(muchos, 'abc123', leerReglas(), V.norma, 'https://flujo');
    expect(t.length).toBeLessThan(65_000);
    expect(t).toContain(marca('abc123'));
  });

  const falso = (abiertas: object[]) => {
    const hechas: string[] = [];
    const web = (async (url: string, o: RequestInit) => {
      const ruta = url.replace('https://api.github.com/repos/yo/repo', '');
      hechas.push(`${o.method} ${ruta}`);
      if (ruta === '/labels') return new Response('{}', { status: 422 });
      return Response.json(o.method === 'GET' ? abiertas : { number: 9, html_url: 'https://github.com/yo/repo/issues/9' });
    }) as typeof fetch;
    return { hechas, g: new GitHub('yo/repo', 'x', web) };
  };
  it('abre una sola, y si ya está abierta con el mismo texto no molesta', async () => {
    const nueva = falso([]);
    expect(await nueva.g.avisar('t', 'c', marca('a'))).toBe('https://github.com/yo/repo/issues/9');
    expect(nueva.hechas.at(-1)).toBe('POST /issues');
    const ya = falso([{ number: 3, html_url: 'u', body: `hola ${marca('a')}` }]);
    expect(await ya.g.avisar('t', 'c', marca('a'))).toBe('u');
    expect(ya.hechas).toHaveLength(1);
    await ya.g.avisar('t', 'c', marca('b'));
    expect(ya.hechas.slice(2)).toEqual(['PATCH /issues/3', 'POST /issues/3/comments']);
  });
  it('si GitHub falla, no lo calla', async () => {
    const g = new GitHub('yo/repo', 'x', (async () => new Response('no', { status: 403 })) as typeof fetch);
    await expect(g.avisar('t', 'c', 'm')).rejects.toThrow('403');
  });
});

describe('en la app', () => {
  it('descarta datos raros o del futuro', () => {
    expect(leerVigilancia({ fecha: '2026-12-24', cambios: [], incidencia: null }, '2026-12-24')).toEqual({ fecha: '2026-12-24', cambios: [], incidencia: null });
    expect(leerVigilancia({ fecha: '2030-01-01', cambios: [] }, '2026-12-24')).toBeNull();
    expect(leerVigilancia({ fecha: 'ayer', cambios: [] }, '2026-12-24')).toBeNull();
    expect(leerVigilancia(null, '2026-12-24')).toBeNull();
    expect(leerVigilancia({ fecha: '2026-12-24', cambios: ['a'], incidencia: 'javascript:alert(1)' }, '2026-12-24')?.incidencia).toBeNull();
  });
  it('la comprobación automática retrasa el aviso de los 6 meses', () => {
    expect(reglasSinComprobar('2027-08-01', REGLAS)).toBe(true);
    expect(reglasSinComprobar('2027-08-01', REGLAS, '2027-02-03')).toBe(false);
    expect(reglasSinComprobar('2027-08-04', REGLAS, '2027-02-03')).toBe(true);
  });
});
