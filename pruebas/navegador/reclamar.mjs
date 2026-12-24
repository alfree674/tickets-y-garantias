/**
 * Comprueba en un navegador real las reclamaciones, las reparaciones y el valor total.
 * Uso: npm run build && node pruebas/navegador/reclamar.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

mkdirSync('capturas', { recursive: true });
const servidor = await preview({ preview: { port: 4195, strictPort: true }, logLevel: 'error' });
const URL_APP = 'http://localhost:4195/';
const navegador = await chromium.launch();
const dia = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('sv-SE');
};
const punto = 'public/demo/silla.jpg';

async function recorrer(nombre, opciones) {
  const contexto = await navegador.newContext({ locale: 'es-ES', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...opciones });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  const errores = [];
  p.on('pageerror', (e) => errores.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errores.push(m.text()));
  const boton = (n) => p.getByRole('button', { name: n, exact: true });
  const enDialogo = (n) => p.getByRole('dialog').getByRole('button', { name: n, exact: true });
  const foto = async (n, completa = true) => {
    await p.waitForTimeout(250);
    await p.screenshot({ path: `capturas/reclamar-${nombre}-${n}.png`, fullPage: completa });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${n}: se sale por la derecha`);
  };

  await p.goto(URL_APP);
  await p.getByText('Ver con datos de prueba').click();
  // Las reclamaciones abiertas salen en el inicio, primero la que necesita algo.
  const abiertas = p.getByRole('list', { name: 'Reclamaciones abiertas' }).getByRole('link');
  await abiertas.first().waitFor();
  assert.match(await abiertas.nth(0).innerText(), /Auriculares\s*Tenían que responder/);
  assert.match(await abiertas.nth(1).innerText(), /Cafetera exprés\s*En reparación/);
  await foto('01-inicio', false);

  // La que se ha pasado del plazo ofrece un recordatorio.
  await abiertas.nth(0).click();
  await p.getByRole('heading', { name: 'Insistir' }).waitFor();
  assert.match(await p.getByLabel('Texto del recordatorio').inputValue(), /No he recibido respuesta[\s\S]*artículo 21\.3/);
  await foto('02-insistir');

  // Un fallo nuevo en algo comprado online hace poco: se puede devolver o usar la garantía.
  await p.goto(`${URL_APP}#/`);
  await p.locator('.pieza', { hasText: 'Estantería metálica' }).click();
  await p.getByRole('link', { name: 'Algo falla' }).click();
  await p.getByRole('radio', { name: /Devolverlo sin dar motivos/ }).waitFor();
  assert.ok(await p.getByRole('radio', { name: /Devolverlo sin dar motivos/ }).isChecked());
  await p.getByRole('radio', { name: /Garantía legal/ }).check();
  await boton('Preparar la carta').click();
  await p.getByText('Cuenta qué le pasa.').waitFor();
  await p.getByLabel('Qué le pasa').fill('Una balda está doblada');
  await p.getByLabel('Añadir foto del problema').setInputFiles(punto);
  await p.locator('.mini').waitFor();
  await p.getByText('El dinero', { exact: true }).click();
  await boton('Preparar la carta').click();
  await p.getByText('Elige un motivo.').waitFor();
  await foto('03-algo-falla');
  await p.getByText('Otro igual', { exact: true }).click();
  await boton('Preparar la carta').click();

  // La carta se rellena sola, se puede cambiar y recuerda quién firma.
  const texto = p.getByLabel('Texto', { exact: true });
  await texto.waitFor();
  assert.match(await texto.inputValue(), /\[Tu nombre y apellidos\]/);
  await p.getByLabel('Tu nombre y apellidos').fill('Nombre Inventado');
  await p.getByLabel('Tu teléfono o correo').fill('correo@ejemplo.es');
  const carta = await texto.inputValue();
  for (const t of ['Casa Norte', 'Una balda está doblada.', 'cambien por otro igual', 'Adjunto el ticket de compra y fotos', 'Nombre Inventado', 'correo@ejemplo.es']) assert.ok(carta.includes(t), t);
  await foto('04-carta');
  await boton('Copiar el texto').click();
  await p.getByText('Texto copiado.').waitFor();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), carta);
  assert.match(await p.getByRole('link', { name: 'Abrir en el correo' }).getAttribute('href'), /^mailto:\?subject=Reclamaci%C3%B3n/);
  await boton('Preparar los archivos').click();
  const [zip] = await Promise.all([p.waitForEvent('download'), boton('Descargar todo en un ZIP').click()]);
  const contenido = readFileSync(await zip.path()).toString('latin1');
  for (const f of ['carta.txt', 'ticket.svg', 'problema.']) assert.ok(contenido.includes(f), f);
  await texto.fill(`${carta}\nCambiado a mano`);
  await boton('Volver al texto de la plantilla').waitFor();
  await p.locator('h1').click();
  await p.waitForTimeout(300);
  await p.reload();
  assert.match(await texto.inputValue(), /Cambiado a mano$/);
  assert.equal(await p.getByLabel('Tu nombre y apellidos').inputValue(), 'Nombre Inventado');

  // Enviada, nota, reparación y cierre.
  await boton('Ya la he enviado').click();
  await enDialogo('Guardar').click();
  await p.getByText(/^Tienen hasta el/).waitFor();
  await p.getByText('Ver lo que enviaste').click();
  await p.getByText('Cambiado a mano').waitFor();
  await p.getByLabel('Apuntar algo').fill('Me piden llevarla. Reclamación 123.');
  await boton('Guardar nota').click();
  await p.locator('.pasos').getByText('Me piden llevarla').waitFor();
  await boton('Lo entrego para reparar').click();
  await enDialogo('Guardar').click();
  await p.getByRole('status').getByText('En reparación', { exact: true }).waitFor();
  await foto('05-seguimiento');
  await boton('Cerrar la reclamación').click();
  await foto('06-cerrar', false);
  await enDialogo('Lo han reparado').click();
  await p.getByText(/^Cerrada el/).waitFor();
  await foto('07-cerrada');
  await p.getByRole('link', { name: 'Estantería metálica' }).click();
  await p.getByRole('heading', { name: 'Fallos y reparaciones' }).waitFor();
  assert.equal(await p.locator('.historial li').count(), 2);
  await p.getByRole('link', { name: 'Algo falla' }).waitFor();

  // Una reparación pagada no alarga la garantía.
  const garantia = p.locator('.fila', { hasText: 'Garantía' }).locator('.fecha');
  const antes = await garantia.innerText();
  await boton('Apuntar una reparación').click();
  await p.getByLabel('Lo llevé el').fill(dia(-7));
  await p.getByLabel('Me lo devolvieron el').fill(dia(-2));
  await p.getByText('Yo', { exact: true }).click();
  await p.getByLabel('Notas').fill('Taller del barrio');
  await foto('08-reparacion', false);
  await enDialogo('Guardar').click();
  await p.getByText('Sin garantía. Taller del barrio').waitFor();
  assert.equal(await garantia.innerText(), antes);
  await p.getByText('Taller del barrio').click();
  await p.getByText('Garantía', { exact: true }).last().click();
  await enDialogo('Guardar').click();
  await p.getByText('En garantía. Taller del barrio').waitFor();
  assert.notEqual(await garantia.innerText(), antes);
  await foto('09-ficha');

  // Entre particulares y fuera de garantía no se inventa un derecho.
  for (const [cosa, aviso] of [['Silla de comedor', /Código Civil/], ['Taladro sin cable', /La garantía acabó/]]) {
    await p.goto(`${URL_APP}#/`);
    await p.locator('.pieza', { hasText: cosa }).click();
    await p.getByRole('link', { name: 'Algo falla' }).click();
    await p.getByRole('heading', { name: 'No está cubierto' }).waitFor();
    await p.getByText(aviso).waitFor();
  }
  await foto('10-no-cubierto');

  // El dinero devuelto cambia el estado y el valor total.
  await p.goto(`${URL_APP}#/`);
  await p.locator('.valor-total').click();
  await p.getByRole('heading', { name: 'Lo que tienes' }).waitFor();
  const total = await p.locator('.total').innerText();
  await foto('11-valor');
  await p.getByRole('link', { name: 'Auriculares' }).click();
  await p.getByRole('link', { name: 'Reclamación', exact: true }).click();
  await boton('Cerrar la reclamación').click();
  await enDialogo('Me han devuelto el dinero').click();
  await p.getByText(/^Cerrada el/).waitFor();
  await p.goto(`${URL_APP}#/valor`);
  await p.getByRole('heading', { name: 'Lo que tienes' }).waitFor();
  assert.notEqual(await p.locator('.total').innerText(), total);
  assert.equal(await p.getByRole('link', { name: 'Auriculares' }).count(), 0);
  assert.deepEqual(errores, []);
  await contexto.close();
  console.log(`reclamar, ${nombre}: bien`);
}

let fallo = null;
try {
  await Promise.all([recorrer('movil', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), recorrer('ordenador', { viewport: { width: 1280, height: 800 } })]);
} catch (e) {
  fallo = e;
}
await navegador.close();
await servidor.close();
if (fallo) console.error(fallo);
process.exit(fallo ? 1 : 0);
