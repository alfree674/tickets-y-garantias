/**
 * Recorre la conexión con Google Drive en un navegador real, contra un Google de mentira.
 * Prepara su propia versión de la app, con un identificador de cliente inventado.
 * No comprueba el Google de verdad: eso solo se puede probar con una cuenta.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import { driveFalso } from '../drive-falso.ts';

process.env.VITE_ID_CLIENTE = 'prueba.apps.googleusercontent.com';
mkdirSync('capturas', { recursive: true });
const outDir = 'node_modules/.cache/app-drive';
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const servidor = await preview({ build: { outDir }, preview: { port: 4198, strictPort: true }, logLevel: 'error' });
const URL_APP = 'http://localhost:4198/';
const navegador = await chromium.launch();

const g = driveFalso();
const google = { silencio: true, entradas: [] };

async function dispositivo(opciones) {
  const contexto = await navegador.newContext({ locale: 'es-ES', acceptDownloads: true, ...opciones });
  const errores = [];
  // Las rutas interceptadas responden aunque no haya conexión: hay que cortarlas aparte.
  let cortada = false;
  const cortar = async (si) => {
    cortada = si;
    await contexto.setOffline(si);
  };
  await contexto.route('https://accounts.google.com/**', (r) => {
    const q = new URL(r.request().url()).searchParams;
    google.entradas.push(Object.fromEntries(q));
    const bien = q.get('prompt') !== 'none' || google.silencio;
    const v = new URLSearchParams(bien ? { state: q.get('state'), access_token: g.TOKEN, token_type: 'Bearer', expires_in: '3599', scope: q.get('scope') } : { state: q.get('state'), error: 'interaction_required' });
    return r.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}#${v}` } });
  });
  await contexto.route('https://www.googleapis.com/**', (r) => {
    const p = r.request();
    if (cortada) return r.abort('internetdisconnected');
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'location' };
    if (p.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (p.url().endsWith('/generate_204')) return r.fulfill({ status: 204, headers: cors });
    const x = g.atender(p.method(), p.url(), p.headers(), p.postDataBuffer() ?? Buffer.alloc(0));
    return x ? r.fulfill({ status: x.estado, headers: { ...x.cabeceras, ...cors }, body: x.cuerpo }) : r.abort();
  });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errores.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text()) && errores.push(m.text()));
  return { p, errores, cortar };
}
const foto = async (p, n) => {
  await p.waitForTimeout(250);
  await p.screenshot({ path: `capturas/drive-${n}.png`, fullPage: true });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${n}: se sale por la derecha`);
};
const guardado = (p) => p.getByText('Guardado en Drive.').waitFor();
const alInicio = async (p) => {
  await p.goto(URL_APP + '#/');
  await p.locator('.rotulo').waitFor();
};

let fallo = null;
try {
  const { p, errores, cortar } = await dispositivo({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.goto(URL_APP);
  await p.getByRole('button', { name: 'Conectar Google Drive' }).waitFor();
  await foto(p, '01-sin-conectar');

  // Una compra hecha antes de conectar, y datos de prueba que no deben subir
  await p.getByText('Ver con datos de prueba').click();
  await p.getByText('9 productos').waitFor();
  await p.goto(URL_APP + '#/nueva');
  await p.getByLabel('Tienda', { exact: true }).fill('Tienda Uno');
  await p.getByLabel('Qué es').fill('Mesa plegable');
  const jpg = readFileSync('public/demo/silla.jpg');
  await p.getByLabel('Foto del producto').setInputFiles({ name: 'mesa.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await p.locator('.foto img').waitFor();
  await p.locator('.ticket input[type=file]').setInputFiles({ name: 'ticket.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await p.locator('.ticket .mini').waitFor();
  await p.getByLabel('Añadir garantía').setInputFiles({ name: 'g.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 inventado') });
  await p.locator('.hoja.pdf').waitFor();
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByRole('heading', { name: 'Mesa plegable' }).waitFor();
  assert.equal(g.peticiones.length, 0, 'sin conectar no debe hablar con Drive');

  // Conectar
  await p.goto(URL_APP + '#/ajustes');
  await p.getByRole('button', { name: 'Conectar Google Drive' }).click();
  await p.getByText('Conectado con prueba@example.com').waitFor();
  await guardado(p);
  await foto(p, '02-ajustes');
  const [ida] = google.entradas;
  assert.equal(ida.redirect_uri, URL_APP);
  assert.equal(ida.scope, 'https://www.googleapis.com/auth/drive.file');
  assert.equal(new URL(p.url()).hash, '#/ajustes', 'el permiso no se queda en la dirección');
  assert.equal(g.de('compra').length, 1);
  assert.equal(g.de('archivo').length, 3);
  const enElMovil = await p.evaluate(() => new Promise((si) => {
    const a = indexedDB.open('archivo-compras');
    a.onsuccess = () => { const q = a.result.transaction('archivos').objectStore('archivos').getAll(); q.onsuccess = () => si(q.result.filter((x) => /mesa|ticket\.jpg|g\.pdf/.test(x.nombre)).length); };
  }));
  assert.equal(enElMovil, 0, 'las fotos subidas se quitan del dispositivo');

  // Las fotos: miniatura en la lista, entera al abrir
  await alInicio(p);
  await p.locator('.pieza', { hasText: 'Mesa plegable' }).locator('img[src^="data:"]').waitFor();
  await foto(p, '03-inicio');
  await p.getByRole('link', { name: /Mesa plegable/ }).click();
  await p.locator('.imagen img[src^="blob:"]').waitFor();
  await p.getByRole('link', { name: /Ticket/ }).click();
  await p.getByRole('img', { name: 'Página 1', exact: true }).waitFor();

  // Sin conexión: se ve la miniatura, se puede añadir y se sube al volver
  await alInicio(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await p.reload();
  await guardado(p);
  await cortar(true);
  await p.reload();
  await p.getByRole('link', { name: /Mesa plegable/ }).click();
  await p.getByRole('link', { name: /Ticket/ }).click();
  await p.getByText('Necesitas conexión para abrirlo').waitFor();
  await p.getByRole('img', { name: 'Página 1, en pequeño' }).waitFor();
  await foto(p, '04-documento-sin-conexion');
  await p.goto(URL_APP + '#/nueva');
  await p.getByLabel('Tienda', { exact: true }).fill('Tienda Dos');
  await p.getByLabel('Qué es').fill('Tostadora');
  await p.locator('.ticket input[type=file]').setInputFiles({ name: 'ticket2.jpg', mimeType: 'image/jpeg', buffer: jpg });
  await p.locator('.ticket .mini').waitFor();
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByRole('heading', { name: 'Tostadora' }).waitFor();
  await alInicio(p);
  await p.getByText('Sin conexión. 1 cambio por subir.').waitFor();
  await foto(p, '05-por-subir');
  assert.equal(g.de('compra').length, 1);
  await cortar(false);
  await guardado(p);
  assert.equal(g.de('compra').length, 2);

  // Otro dispositivo: ordenador
  const o = await dispositivo({ viewport: { width: 1280, height: 800 } });
  await o.p.goto(URL_APP);
  await o.p.getByRole('button', { name: 'Conectar Google Drive' }).click();
  await o.p.getByText('2 productos').waitFor();
  await guardado(o.p);
  await foto(o.p, '06-ordenador');

  // Cambio en los dos a la vez
  const renombrar = async (x, de, a) => {
    await alInicio(x);
    await x.getByRole('link', { name: new RegExp(de) }).click();
    await x.getByRole('link', { name: 'Editar' }).click();
    await x.getByLabel('Qué es').fill(a);
    await x.getByRole('button', { name: 'Guardar' }).click();
    await x.getByRole('heading', { name: a, exact: true }).waitFor();
    await alInicio(x);
  };
  await cortar(true);
  await renombrar(p, 'Mesa plegable', 'Mesa del salón');
  await renombrar(o.p, 'Mesa plegable', 'Mesa de la cocina');
  await guardado(o.p);
  await cortar(false);
  await p.getByRole('link', { name: 'Elegir versión' }).waitFor();
  await foto(p, '07-aviso-conflicto');
  await p.getByRole('link', { name: 'Elegir versión' }).click();
  await p.getByRole('cell', { name: 'Mesa de la cocina' }).waitFor();
  await foto(p, '08-conflicto');
  await p.getByRole('button', { name: 'Quedarme con la de aquí' }).click();
  await guardado(p);
  await o.p.reload();
  await o.p.getByRole('link', { name: /Mesa del salón/ }).waitFor();

  // El permiso caduca: al abrir se renueva solo; si Google pide algo, queda un botón
  const caducar = () => p.evaluate(() => sessionStorage.clear());
  const antes = google.entradas.length;
  await caducar();
  await p.reload();
  await guardado(p);
  assert.equal(google.entradas.length, antes + 1);
  assert.equal(google.entradas.at(-1).prompt, 'none');
  assert.equal(google.entradas.at(-1).login_hint, 'prueba@example.com');
  google.silencio = false;
  await caducar();
  await p.reload();
  await p.getByText('Google pide que entres otra vez.').waitFor();
  await p.reload();
  await p.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
  assert.equal(google.entradas.length, antes + 2, 'no debe insistir');
  await foto(p, '09-entrar');
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await guardado(p);

  // Una respuesta que no hemos pedido no vale
  await p.goto(URL_APP + '?x#state=falso&access_token=robado&scope=https://www.googleapis.com/auth/drive.file');
  await p.getByText('No se ha podido comprobar la respuesta de Google').waitFor();
  assert.ok(!p.url().includes('robado'));

  // Copia completa: exportar, borrar una compra, importar
  await p.goto(URL_APP + '#/ajustes');
  await p.getByRole('button', { name: 'Preparar una copia' }).click();
  const [descarga] = await Promise.all([p.waitForEvent('download'), p.getByRole('link', { name: /Guardar la copia/ }).click()]);
  assert.match(descarga.suggestedFilename(), /^archivo-.*\.copia\.zip$/);
  const zip = readFileSync(await descarga.path());
  await alInicio(p);
  await p.getByRole('link', { name: /Tostadora/ }).click();
  await p.getByRole('link', { name: 'Editar' }).click();
  await p.getByRole('button', { name: 'Borrar esta compra' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click();
  await p.getByText('Compra borrada.').waitFor();
  await guardado(p);
  await o.p.reload();
  await o.p.getByText('1 producto', { exact: true }).waitFor();
  await p.goto(URL_APP + '#/ajustes');
  await p.getByLabel('Archivo de la copia').setInputFiles({ name: 'copia.zip', mimeType: 'application/zip', buffer: zip });
  await p.getByText('Hay 1 compra que no tienes. 1 ya está igual.').waitFor();
  await foto(p, '10-importar');
  await p.getByRole('dialog').getByRole('button', { name: 'Importar', exact: true }).click();
  await p.getByText('1 compra importada.').waitFor();
  await guardado(p);
  await o.p.reload();
  await o.p.getByRole('link', { name: /Tostadora/ }).click();
  await o.p.getByRole('link', { name: /Ticket/ }).click();
  await o.p.getByRole('img', { name: 'Página 1', exact: true }).waitFor();

  // Desconectar quita lo mío del dispositivo, no de Drive
  await p.getByRole('button', { name: 'Desconectar' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Desconectar' }).click();
  await p.getByText('Dispositivo desconectado.').waitFor();
  await alInicio(p);
  await p.getByText('9 productos').waitFor();
  assert.equal(g.de('compra').filter((f) => !f.trashed).length, 2);

  assert.deepEqual([...errores, ...o.errores], []);
  console.log('drive: bien');
} catch (e) {
  fallo = e;
}
await navegador.close();
await servidor.close();
if (fallo) {
  console.error(fallo);
  process.exit(1);
}
process.exit(0);
