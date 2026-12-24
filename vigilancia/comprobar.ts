/**
 * Compara el texto oficial con el último revisado. Lo ejecuta cada mes
 * .github/workflows/vigilar-ley.yml. Nunca toca las reglas de la app.
 *
 *   node vigilancia/comprobar.ts --solo-mirar     enseña si hay cambios y no guarda nada
 *   node vigilancia/comprobar.ts                  además avisa en GitHub y apunta la fecha
 *   node vigilancia/comprobar.ts --revisado=xxx   da por revisado el texto con ese código
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as esperar } from 'node:timers/promises';
import { comparar, huella, leerArticulos, leerDerogacion, leerDirectiva, type Foto, type Vigilado } from './boe.ts';
import { ETIQUETA, ETIQUETA_FALLO, GitHub } from './github.ts';
import { informe, marca } from './informe.ts';
import { leerReglas } from './reglas.ts';

const REFERENCIA = new URL('./referencia.json', import.meta.url);
const RESULTADO = new URL('../public/vigilancia.json', import.meta.url);
const leer = (u: URL) => JSON.parse(readFileSync(u, 'utf8'));
const escribir = (u: URL, x: object) => writeFileSync(u, `${JSON.stringify(x, null, 2)}\n`);

/** El BOE responde 503 de vez en cuando: se insiste durante un par de minutos. */
async function descargar(url: string, accept: string): Promise<string> {
  let motivo = '';
  for (const pausa of [0, 5, 15, 40, 60]) {
    await esperar(pausa * 1000);
    try {
      const r = await fetch(url, { headers: { accept }, signal: AbortSignal.timeout(60_000) });
      if (r.ok) return await r.text();
      motivo = `ha respondido ${r.status}`;
    } catch (e) {
      motivo = `no ha respondido (${e instanceof Error ? e.message : e})`;
    }
  }
  throw new Error(`${url} ${motivo}.`);
}

async function mirar(v: Vigilado): Promise<Foto> {
  const api = `https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/${v.norma}`;
  const derogacion = leerDerogacion(await descargar(`${api}/metadatos`, 'application/xml'));
  const articulos = leerArticulos(await descargar(`${api}/texto`, 'application/xml'), v.tramos);
  const directivas = [];
  for (const { id } of v.directivas) directivas.push({ id, incorporadaPor: leerDirectiva(await descargar(`https://www.boe.es/buscar/doc.php?id=${id}`, 'text/html'), id) });
  return { derogacion, articulos, directivas };
}

const soloMirar = process.argv.includes('--solo-mirar');
const revisado = process.argv.find((a) => a.startsWith('--revisado='))?.slice(11).trim() ?? '';
const vigilado: Vigilado = leer(new URL('./vigilado.json', import.meta.url));
const ahora = await mirar(vigilado);
const codigo = huella(ahora);
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });

if (revisado && revisado !== codigo) throw new Error(`El código ${revisado} no es el del texto actual, que es ${codigo}. Puede que haya vuelto a cambiar: mira la incidencia.`);
if (revisado && !soloMirar) escribir(REFERENCIA, { revisado: hoy, ...ahora });
if (!existsSync(REFERENCIA)) throw new Error(`Falta vigilancia/referencia.json. Para crearlo: --revisado=${codigo}`);

const cambios = comparar(leer(REFERENCIA), ahora, vigilado);
console.log(`${ahora.articulos.length} artículos comprobados. Código del texto: ${codigo}.`);
console.log(cambios.length ? cambios.map((c) => `${c.titulo}: ${c.resumen}\n${c.diferencia.join('\n')}`).join('\n\n') : 'Sin cambios desde la última revisión.');

if (!soloMirar) {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
  const github = GITHUB_TOKEN && GITHUB_REPOSITORY ? new GitHub(GITHUB_REPOSITORY, GITHUB_TOKEN) : null;
  let incidencia: string | null = null;
  // Primero avisar y después apuntar la fecha: si el aviso falla, no consta como comprobado.
  if (github && cambios.length) {
    const flujo = `https://github.com/${GITHUB_REPOSITORY}/actions/workflows/vigilar-ley.yml`;
    incidencia = await github.avisar(`Ha cambiado la ley: ${cambios.length === 1 ? cambios[0].titulo : `${cambios.length} cambios`}`, informe(cambios, codigo, leerReglas(), vigilado.norma, flujo), marca(codigo));
  }
  if (github) {
    if (!cambios.length) await github.cerrar(ETIQUETA, revisado ? 'Texto dado por revisado.' : 'El texto oficial vuelve a ser el revisado.');
    await github.cerrar(ETIQUETA_FALLO, 'La comprobación vuelve a funcionar.');
  }
  escribir(RESULTADO, { fecha: hoy, cambios: cambios.map((c) => c.titulo), incidencia });
}
