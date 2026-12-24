/**
 * Comprueba en un navegador real el calendario y los avisos sobre la ley.
 * Uso: npm run build && node pruebas/navegador/avisos.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

mkdirSync('capturas', { recursive: true });
const servidor = await preview({ preview: { port: 4196, strictPort: true }, logLevel: 'error' });
const URL_APP = 'http://localhost:4196/';
const navegador = await chromium.launch();
const movil = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

async function abrir(opciones, vigilancia, dia) {
  // Sin service worker cuando se finge la respuesta: si no, contestaría él.
  const contexto = await navegador.newContext({ locale: 'es-ES', acceptDownloads: true, serviceWorkers: vigilancia ? 'block' : 'allow', ...opciones });
  if (vigilancia) await contexto.route('**/vigilancia.json', (r) => r.fulfill(vigilancia));
  const p = await contexto.newPage();
  if (dia) await p.clock.setFixedTime(new Date(`${dia}T10:00:00`));
  p.setDefaultTimeout(8000);
  const errores = [];
  p.on('pageerror', (e) => errores.push(String(e)));
  await p.goto(URL_APP);
  const foto = async (n, completa = false) => {
    await p.waitForTimeout(250);
    await p.screenshot({ path: `capturas/avisos-${n}.png`, fullPage: completa });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${n}: se sale por la derecha`);
  };
  return { contexto, p, errores, foto };
}
const descargar = async (p, boton) => {
  const [d] = await Promise.all([p.waitForEvent('download'), boton.click()]);
  return { nombre: d.suggestedFilename(), texto: readFileSync(await d.path(), 'utf8') };
};
const citas = (t) => t.match(/BEGIN:VEVENT/g)?.length ?? 0;

async function calendario(nombre, opciones) {
  const { contexto, p, errores, foto } = await abrir(opciones);
  await p.getByText('Ver con datos de prueba').click();
  await p.getByRole('link', { name: /Estantería metálica/ }).click();
  await p.getByRole('button', { name: 'Añadir al calendario' }).click();
  await foto(`${nombre}-ficha`);
  const uno = await descargar(p, p.getByRole('button', { name: 'Archivo para el calendario' }));
  assert.equal(uno.nombre, 'vencimientos.ics');
  // Aviso previo y último día, de devolución y de garantía.
  assert.equal(citas(uno.texto), 4);
  const enlaces = p.getByRole('dialog').getByRole('link');
  assert.equal(await enlaces.count(), 2);
  assert.match(await enlaces.first().getAttribute('href'), /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=/);
  await p.getByRole('button', { name: 'Cerrar' }).click();

  // Lo que no tiene plazos no ofrece calendario.
  await p.goto(`${URL_APP}#/`);
  await p.getByRole('link', { name: /Silla de comedor/ }).click();
  await p.getByRole('heading', { name: 'Silla de comedor' }).waitFor();
  assert.equal(await p.getByRole('button', { name: 'Añadir al calendario' }).count(), 0);

  // En Ajustes solo cuentan las compras propias.
  await p.goto(`${URL_APP}#/ajustes`);
  assert.ok(await p.getByRole('button', { name: 'No hay vencimientos' }).isDisabled());
  await p.goto(`${URL_APP}#/nueva`);
  await p.getByLabel('Tienda', { exact: true }).fill('Tienda Nueva');
  await p.getByLabel('Qué es').fill('Mesa');
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByText('Compra guardada.').waitFor();
  await p.goto(`${URL_APP}#/ajustes`);
  const todos = await descargar(p, p.getByRole('button', { name: 'Exportar 1 vencimiento' }));
  assert.match(todos.nombre, /^vencimientos-\d{4}-\d\d-\d\d\.ics$/);
  assert.equal(citas(todos.texto), 2);
  await p.getByText('Comparados con el texto oficial').scrollIntoViewIfNeeded();
  await foto(`${nombre}-ajustes`, true);
  assert.equal(await p.locator('.discrepancia').count(), 0);

  // La fecha de la comprobación se ve también sin conexión.
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await p.reload();
  await p.waitForFunction(async () => (await (await caches.open('archivo-vigilancia')).keys()).length > 0);
  const linea = await p.getByText('Comparados con el texto oficial').innerText();
  await contexto.setOffline(true);
  await p.reload();
  await p.getByText(linea).waitFor();
  assert.deepEqual(errores, []);
  await contexto.close();
}

async function leyCambiada() {
  const incidencia = 'https://github.com/alguien/algo/issues/1';
  const hoy = new Date().toLocaleDateString('sv-SE');
  const { contexto, p, errores, foto } = await abrir(movil, { json: { fecha: hoy, cambios: ['Artículo 120'], incidencia } });
  await p.getByText('La ley ha cambiado y falta revisarlo: Artículo 120.').waitFor();
  await foto('ley-inicio');
  await p.getByRole('link', { name: 'Ver los plazos' }).click();
  assert.equal(await p.getByRole('link', { name: 'Ver qué ha cambiado' }).getAttribute('href'), incidencia);
  await foto('ley-ajustes', true);
  assert.deepEqual(errores, []);
  await contexto.close();
}

async function sinComprobar() {
  const { contexto, p, errores } = await abrir(movil, { json: { fecha: '2027-01-03', cambios: [], incidencia: null } }, '2027-07-04');
  await p.getByText('Hace más de 6 meses que no se comprueban').waitFor();
  await contexto.close();
  // Si el archivo no se puede leer, cuenta la fecha de las propias reglas.
  const roto = await abrir(movil, { status: 404, body: 'no' }, '2040-01-01');
  await roto.p.getByText('Hace más de 6 meses que no se comprueban').waitFor();
  assert.deepEqual([...errores, ...roto.errores], []);
  await roto.contexto.close();
}

let fallo = null;
try {
  await Promise.all([calendario('movil', movil), calendario('ordenador', { viewport: { width: 1280, height: 800 } }), leyCambiada(), sinComprobar()]);
  console.log('avisos: bien');
} catch (e) {
  fallo = e;
}
await navegador.close();
await servidor.close();
if (fallo) console.error(fallo);
process.exit(fallo ? 1 : 0);
