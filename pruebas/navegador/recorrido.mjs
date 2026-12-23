/**
 * Recorre la app compilada en un navegador real, en tamaño móvil y de ordenador.
 * Uso: npm run build && npm run recorrido
 * Deja capturas en ./capturas para revisarlas a ojo.
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';

mkdirSync('capturas', { recursive: true });
const servidor = await preview({ preview: { port: 4199, strictPort: true }, logLevel: 'error' });
const URL_APP = 'http://localhost:4199/';
const navegador = await chromium.launch();

const dia = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function recorrer(nombre, opciones) {
  const contexto = await navegador.newContext({ locale: 'es-ES', ...opciones });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  const errores = [];
  p.on('pageerror', (e) => errores.push(String(e)));
  p.on('console', (m) => m.type() === 'error' && errores.push(m.text()));
  const foto = async (n, completa = false) => {
    await p.waitForTimeout(250);
    await p.screenshot({ path: `capturas/${nombre}-${n}.png`, fullPage: completa });
    const sobra = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(sobra <= 0, `${n}: la página se sale ${sobra}px por la derecha`);
  };
  // Una foto grande con texto, hecha en el propio navegador.
  const imagen = async (texto, w = 3000, h = 4000) => ({
    name: `${texto}.jpg`,
    mimeType: 'image/jpeg',
    buffer: Buffer.from(
      await p.evaluate(([t, w, h]) => {
        const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, w, h);
        x.fillStyle = '#000';
        x.font = '120px monospace';
        for (let y = 300; y < h; y += 300) x.fillText(t + ' 12,34', 200, y);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      }, [texto, w, h]),
      'base64',
    ),
  });

  await p.goto(URL_APP);
  await p.getByText('Ver con datos de prueba').waitFor();
  await foto('01-vacio');
  await p.getByText('Ver con datos de prueba').click();
  await p.getByText('9 productos').waitFor();
  const piezas = p.locator('.pieza');
  assert.equal(await piezas.count(), 9);
  assert.match(await piezas.nth(0).innerText(), /Estantería metálica\s*6 días para devolver/);
  await foto('02-inicio');
  await foto('03-inicio-entera', true);

  // Filtros y buscador
  await p.getByRole('button', { name: 'En reparación' }).click();
  assert.equal(await piezas.count(), 1);
  await p.getByRole('button', { name: 'Todo' }).click();
  await p.getByLabel('Buscar en el archivo').fill('bateria inexistente');
  await p.getByText('Nada con esos filtros').waitFor();
  await p.getByRole('button', { name: 'Ver todo' }).click();
  await p.getByLabel('Buscar en el archivo').fill('ESTANTERIA');
  assert.equal(await piezas.count(), 1);
  await p.getByLabel('Buscar en el archivo').fill('');

  // Ficha, corregir fecha y añadir un documento
  await piezas.nth(0).click();
  await p.getByRole('heading', { name: 'Estantería metálica' }).waitFor();
  await foto('04-ficha', true);
  await p.getByText('De dónde sale').first().click();
  await foto('05-ficha-detalle', true);
  await p.getByLabel('Corregir fecha de devolución').fill(dia(3));
  await p.getByRole('button', { name: 'Corregir', exact: true }).first().click();
  await p.locator('.imagen .plazo', { hasText: '3 días para devolver' }).waitFor();
  await p.getByLabel('Añadir uso').setInputFiles(await imagen('uso'));
  await p.locator('.docs a', { hasText: 'Uso' }).click();
  await p.locator('.paginas img').waitFor();
  assert.deepEqual(await p.locator('.paginas img').evaluate((i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight])), [1650, 2200]);
  await foto('06-documento');
  await p.getByRole('button', { name: 'Quitar' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Quitar' }).click();
  await p.getByText('No hay ningún archivo').waitFor();
  await p.getByRole('button', { name: 'Volver' }).click();

  // Estado
  await p.getByRole('button', { name: 'Cambiar estado' }).click();
  await foto('07-estado');
  await p.getByRole('button', { name: 'Lo he devuelto' }).click();
  await p.locator('.imagen .plazo', { hasText: 'Devuelto' }).waitFor();
  await p.getByRole('button', { name: 'Volver' }).click();
  await p.getByRole('button', { name: 'Devuelto' }).click();
  assert.equal(await piezas.count(), 1);
  await p.getByRole('button', { name: 'Todo' }).click();

  // Compra nueva: errores, borrador y guardado
  await p.getByRole('link', { name: 'Añadir' }).click();
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByText('Pon la tienda.').waitFor();
  await p.getByLabel('Tienda', { exact: true }).fill('Tienda Nueva');
  await p.locator('.ticket input[type=file]').setInputFiles([await imagen('ticket'), await imagen('ticket largo', 1500, 7000)]);
  await p.locator('.ticket .mini').nth(1).waitFor();
  await p.getByText('Online o por teléfono').click();
  await p.getByLabel('Fecha de compra').fill(dia(-5));
  await p.waitForTimeout(700);
  await p.reload();
  await p.getByText('Esto es lo que dejaste a medias.').waitFor();
  assert.equal(await p.getByLabel('Tienda', { exact: true }).inputValue(), 'Tienda Nueva');
  assert.equal(await p.locator('.ticket .mini').count(), 2);
  await p.getByLabel('Qué es').fill('Mesa plegable');
  await p.getByLabel('Precio en euros').fill('1.234,50');
  await p.getByLabel('Fecha de entrega').fill(dia(-2));
  await p.getByLabel('Foto del producto').setInputFiles(await imagen('mesa', 1600, 1200));
  await p.locator('.foto img').waitFor();
  await p.getByRole('button', { name: 'Otro producto del mismo ticket' }).click();
  await p.getByLabel('Qué es').nth(1).fill('Dos taburetes con un nombre bastante largo');
  await p.getByLabel('Precio en euros').nth(1).fill('hola');
  await p.getByText('Por días').click();
  await p.getByLabel('Cuántos días').fill('7');
  await p.getByLabel('Texto de las condiciones').fill('Pagado con 4111 1111 1111 1111');
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByText('Escríbelo así: 149,90').waitFor();
  await p.getByText('Parece un número de tarjeta').waitFor();
  await p.getByLabel('Precio en euros').nth(1).fill('60');
  await p.getByLabel('Texto de las condiciones').fill('Devoluciones en 7 días.');
  await p.getByLabel('Fecha de entrega').nth(1).fill(dia(-1));
  assert.equal(await p.locator('.campo .error').count(), 0);
  await p.locator('.resumen .discrepancia').first().waitFor();
  await foto('08-anadir', true);
  await p.evaluate(() => scrollTo(0, 0));
  await foto('09-anadir-arriba');
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByText('Compra guardada.').waitFor();
  await p.getByText('11 productos').waitFor();

  // Vuelve a estar tras recargar, y se puede editar
  await p.reload();
  await p.getByRole('link', { name: /Mesa plegable/ }).click();
  await p.getByText('1.234,50').waitFor();
  await p.locator('.imagen .plazo', { hasText: '13 días para devolver' }).waitFor();
  await p.getByRole('link', { name: 'Editar' }).click();
  await p.getByLabel('Qué es').first().fill('Mesa plegable azul');
  await p.getByRole('button', { name: 'Volver' }).click();
  await p.getByRole('button', { name: 'Seguir editando' }).click();
  await p.getByRole('button', { name: 'Guardar' }).click();
  await p.getByRole('heading', { name: 'Mesa plegable azul' }).waitFor();

  // Borrar los datos de prueba no toca lo tuyo
  await p.goto(URL_APP + '#/ajustes');
  await p.getByRole('heading', { name: 'Ajustes' }).waitFor();
  await foto('10-ajustes', true);
  await p.getByRole('button', { name: 'Borrar los datos de prueba' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click();
  await p.getByRole('button', { name: 'Cargar datos de prueba' }).waitFor();
  await p.goto(URL_APP + '#/');
  await p.getByText('2 productos').waitFor();

  // Sin conexión
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await p.reload();
  await contexto.setOffline(true);
  await p.reload();
  await p.getByRole('link', { name: /Mesa plegable azul/ }).click();
  await p.locator('.imagen img').waitFor();
  await p.getByRole('link', { name: 'Editar' }).click();
  await p.getByRole('button', { name: 'Borrar esta compra' }).click();
  await p.getByRole('dialog').getByRole('button', { name: 'Borrar' }).click();
  await p.getByText('Ver con datos de prueba').waitFor();
  await p.getByText('Compra borrada.').waitFor();
  assert.deepEqual(errores, []);
  await contexto.close();
  console.log(`${nombre}: bien`);
}

let fallo = null;
try {
  await Promise.all([
    recorrer('movil', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
    recorrer('ordenador', { viewport: { width: 1280, height: 800 } }),
  ]);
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
