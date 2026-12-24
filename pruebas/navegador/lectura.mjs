/**
 * Lee tickets inventados en la app compilada: foto torcida y con sombra, factura en PDF y PDF escaneado.
 * Uso: npm run build && node pruebas/navegador/lectura.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

mkdirSync('capturas', { recursive: true });
const servidor = await preview({ preview: { port: 4201, strictPort: true }, logLevel: 'error' });
const URL_APP = 'http://localhost:4201/';
const navegador = await chromium.launch();

const TICKET = [
  '      LIBRERIA EL FARO', '   Pl. Mayor 4 - 40001 Segovia', '', 'Fecha: 05/12/2025  11:03', '',
  'LAMPARA DE LECTURA USB    24,90', 'CUADERNO A5                6,50', 'BOLSA                      0,10', '',
  'TOTAL EUR                 31,50', '', 'Devoluciones: 30 días con ticket',
];

/** Una foto del ticket sobre una mesa oscura, girada y con media sombra. */
const foto = (p, renglones, grados) => p.evaluate(([ls, grados]) => {
  const c = Object.assign(document.createElement('canvas'), { width: 2400, height: 3200 });
  const x = c.getContext('2d');
  x.fillStyle = '#5b4a3c';
  x.fillRect(0, 0, 2400, 3200);
  x.translate(1200, 1600);
  x.rotate((grados * Math.PI) / 180);
  const alto = ls.length * 90 + 300;
  x.fillStyle = '#f2f0ea';
  x.fillRect(-850, -alto / 2, 1700, alto);
  x.fillStyle = '#333';
  x.font = '64px "Liberation Mono", "DejaVu Sans Mono", monospace';
  ls.forEach((t, i) => x.fillText(t, -700, -alto / 2 + 180 + i * 90, 1400));
  x.setTransform(1, 0, 0, 1, 0, 0);
  const s = x.createLinearGradient(0, 0, 2400, 1200);
  s.addColorStop(0.35, 'rgb(0 0 0 / 0)');
  s.addColorStop(0.7, 'rgb(0 0 0 / 0.4)');
  x.fillStyle = s;
  x.fillRect(0, 0, 2400, 3200);
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}, [renglones, grados]);
const archivo = (name, mimeType, base64) => ({ name, mimeType, buffer: Buffer.from(base64, 'base64') });

async function conPagina(nombre, opciones, f) {
  const contexto = await navegador.newContext({ locale: 'es-ES', ...opciones });
  const p = await contexto.newPage();
  p.setDefaultTimeout(30_000);
  const errores = [];
  const fuera = [];
  p.on('pageerror', (e) => errores.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errores.push(m.text()));
  contexto.on('request', (r) => { if (!/^(http:\/\/localhost:4201\/|data:|blob:)/.test(r.url())) fuera.push(r.url()); });
  await p.goto(URL_APP + '#/nueva');
  await p.getByRole('heading', { name: 'Añadir' }).waitFor();
  await f(p, contexto);
  assert.deepEqual(errores, []);
  // El ticket no sale del dispositivo, y el lector no se pide a otros servidores.
  assert.deepEqual(fuera, []);
  await contexto.close();
  console.log(`${nombre}: bien`);
}
const captura = (p, n, completa = false) => p.waitForTimeout(250).then(() => p.screenshot({ path: `capturas/lectura-${n}.png`, fullPage: completa }));
const subir = async (p, a) => {
  await p.locator('.ticket input[type=file]').setInputFiles(a);
  await p.getByRole('button', { name: 'Leer los datos del ticket' }).waitFor();
};
const leer = async (p) => {
  await p.getByRole('button', { name: 'Leer los datos del ticket' }).click();
  const d = p.getByRole('dialog', { name: 'Esto se ha leído' });
  await d.waitFor();
  return d;
};

const movil = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const casos = [
  () => conPagina('foto en el móvil', movil, async (p, contexto) => {
    const jpg = await foto(p, TICKET, 4);
    // Nada del lector se descarga hasta que hace falta.
    assert.equal(await p.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('/lector/')).length), 0);
    await p.getByText('Foto o PDF').waitFor();
    await subir(p, archivo('ticket.jpg', 'image/jpeg', jpg));

    // Cancelar no deja nada a medias
    await p.getByRole('button', { name: 'Leer los datos del ticket' }).click();
    await p.getByRole('button', { name: 'Cancelar' }).click();
    await p.getByRole('button', { name: 'Leer los datos del ticket' }).waitFor();

    const d = await leer(p);
    await captura(p, '01-revisar');
    await d.getByRole('checkbox', { name: /Lámpara de lectura USB.*24,90/ }).waitFor();
    assert.equal(await d.getByRole('checkbox', { name: /Bolsa/ }).isChecked(), false);
    assert.equal(await d.getByRole('checkbox', { name: /Devolución 30 días/ }).isChecked(), false);
    await d.getByRole('checkbox', { name: /Devolución 30 días/ }).check();
    await d.getByRole('button', { name: 'Usar con 2 productos' }).click();
    assert.equal(await p.getByLabel('Tienda', { exact: true }).inputValue(), 'Libreria el Faro');
    assert.equal(await p.getByLabel('Fecha de compra').inputValue(), '2025-12-05');
    assert.deepEqual(await p.getByLabel('Qué es').evaluateAll((x) => x.map((i) => i.value)), ['Lámpara de lectura USB', 'Cuaderno A5']);
    assert.deepEqual(await p.getByLabel('Precio en euros').evaluateAll((x) => x.map((i) => i.value)), ['24,90', '6,50']);
    assert.equal(await p.getByLabel('Cuántos días').inputValue(), '30');
    await captura(p, '02-formulario', true);

    // Leer otra vez no duplica lo que ya está
    const otra = await leer(p);
    assert.equal(await otra.getByRole('checkbox', { checked: true }).count(), 0);
    await otra.getByRole('button', { name: 'No usar nada' }).click();
    await p.getByRole('button', { name: 'Guardar' }).click();
    await p.getByText('2 productos').waitFor();

    // Ya descargado, funciona sin conexión
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await p.reload();
    await contexto.setOffline(true);
    await p.goto(URL_APP + '#/nueva');
    await p.reload();
    await subir(p, archivo('ticket.jpg', 'image/jpeg', jpg));
    await (await leer(p)).getByText('Cuaderno A5').first().waitFor();
  }),

  () => conPagina('corregir y aprender', movil, async (p) => {
    const bar = ['      BAR INVENTADO S.L.', '', 'Fecha: 05/12/2025  21:03', '', 'TERCIO CRUZCANPO           2,50', 'TAPA XURRELO               3,00', '', 'TOTAL EUR                  5,50'];
    const jpg = archivo('bar.jpg', 'image/jpeg', await foto(p, bar, 2));
    await subir(p, jpg);
    let d = await leer(p);
    // Lo corregido se ve, y se puede deshacer.
    await d.getByRole('checkbox', { name: /Tercio Cruzcampo.*En el ticket se lee «Tercio cruzcanpo»/ }).waitFor();
    await captura(p, '05-corregido');
    await d.getByRole('button', { name: 'Dejarlo como se lee' }).click();
    await d.getByRole('checkbox', { name: /^Tercio cruzcanpo 2,50/ }).waitFor();
    await d.getByRole('button', { name: 'Volver a corregirlo' }).click();
    // Solo se marca lo dudoso.
    await d.getByText('1 nombre dudoso').waitFor();
    assert.equal(await d.locator('fieldset em').count(), 1);
    await d.getByRole('button', { name: 'Usar con 2 productos' }).click();
    await p.getByText('No se reconoce «xurrelo»').waitFor();
    await captura(p, '06-dudoso', true);
    await p.getByLabel('Qué es').nth(1).fill('Tapa churrelo');
    assert.equal(await p.getByText('No se reconoce').count(), 0);
    await p.getByLabel('Tienda', { exact: true }).fill('La Taberna');
    await p.getByRole('button', { name: 'Guardar' }).click();
    await p.getByText('Ha aprendido 2 nombres para la próxima vez').waitFor();

    // La próxima vez sale bien
    await p.goto(URL_APP + '#/nueva');
    await subir(p, jpg);
    d = await leer(p);
    await d.getByRole('checkbox', { name: /Tienda La Taberna/ }).waitFor();
    await d.getByRole('checkbox', { name: /Tapa churrelo.*En el ticket se lee «Tapa xurrelo»/ }).waitFor();
    assert.equal(await d.getByText('Compruébalo').count(), 0);
    await d.getByRole('button', { name: 'No usar nada' }).click();

    await p.goto(URL_APP + '#/ajustes');
    await p.getByText('2 correcciones aprendidas').click();
    await captura(p, '07-aprendido', true);
    await p.getByRole('button', { name: 'Quitar xurrelo' }).click();
    await p.getByText('1 corrección aprendida').waitFor();
  }),

  () => conPagina('del revés y con tarjeta', movil, async (p) => {
    await subir(p, archivo('t.jpg', 'image/jpeg', await foto(p, [...TICKET, 'VISA 4111 1111 1111 1111'], 180)));
    const d = await leer(p);
    await d.getByText('número de tarjeta entero').waitFor();
    await d.getByText('Lámpara de lectura USB').first().waitFor();
    await captura(p, '03-tarjeta');
  }),

  () => conPagina('PDF en el ordenador', { viewport: { width: 1280, height: 800 } }, async (p, contexto) => {
    const aux = await contexto.newPage();
    await aux.setContent(`<body style="font:14px sans-serif"><h1>Factura</h1><p>Vendido por Tienda Inventada S.L.<p>Fecha del pedido: 10 diciembre 2025<br>Número del pedido 000-1111111
      <table width=100%><tr><th align=left width=50%>Descripción<th>Cant.<th>Precio unitario<th>Importe</tr>
      <tr><td>Aspirador sin cable con dos baterías y soporte de pared, color gris oscuro mate<td>1<td>129,00 €<td>129,00 €</tr>
      <tr><td>Gastos de envío<td><td><td>4,99 €</tr></table><p>Total factura 133,99 €`);
    const pdf = await aux.pdf({ format: 'A4' });
    await aux.setContent(`<body style="margin:0"><img style="width:100%" src="data:image/jpeg;base64,${await foto(aux, TICKET, 2)}">`);
    const escaneado = await aux.pdf({ format: 'A4' });
    await aux.close();

    await subir(p, { name: 'factura.pdf', mimeType: 'application/pdf', buffer: pdf });
    let d = await leer(p);
    await captura(p, '04-pdf');
    assert.match(await d.getByRole('checkbox', { name: /Aspirador/ }).evaluate((x) => x.closest('label').innerText), /gris oscuro mate\s+129,00/);
    await d.getByRole('checkbox', { name: /Compra Online/ }).check();
    await d.getByRole('button', { name: 'Usar con 1 producto' }).click();
    assert.equal(await p.getByLabel('Fecha de compra').inputValue(), '2025-12-10');
    assert.equal(await p.getByLabel('Online o por teléfono').isChecked(), true);

    await p.getByRole('button', { name: 'Quitar archivo 1' }).click();
    await subir(p, { name: 'escaneado.pdf', mimeType: 'application/pdf', buffer: escaneado });
    d = await leer(p);
    await d.getByText('Lámpara de lectura USB').first().waitFor();
    await d.getByText('Ahora pone 10 dic 2025').waitFor();
    await d.getByRole('button', { name: 'No usar nada' }).click();

    // Un PDF roto se avisa y no rompe nada
    await p.getByRole('button', { name: 'Quitar archivo 1' }).click();
    await subir(p, { name: 'roto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 roto') });
    await p.getByRole('button', { name: 'Leer los datos del ticket' }).click();
    await p.getByText('No se ha podido leer').waitFor();
  }),
];

let fallo = null;
try {
  await Promise.all(casos.map((f) => f()));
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
