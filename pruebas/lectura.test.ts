import { describe, expect, it } from 'vitest';
import { compraVacia } from '../src/datos/modelo';
import { aplicar, eleccionInicial } from '../src/lectura/aplicar';
import { postura, limpiar } from '../src/lectura/imagen';
import { enMinusculas, interpretar } from '../src/lectura/interpretar';
import { enLineas, unirPaginas, type Linea } from '../src/lectura/lineas';

const hoy = '2026-12-23';
const lineas = (t: string): Linea[] => t.trim().split('\n').map((texto) => ({ texto: texto.trim(), confianza: 90 }));
const leer = (t: string, mas: { tiendas?: string[]; pdf?: boolean } = {}) => interpretar(lineas(t), { hoy, ...mas });
const resumen = (l: ReturnType<typeof leer>) => l.productos.map((p) => [p.nombre, p.centimos]);

describe('tickets de tienda', () => {
  it('uno normal, con código de barras, detalle de unidades e IVA', () => {
    const l = leer(`
      ELECTRO PRUEBA ALCALA
      ELECTRO PRUEBA, S.A.U.
      NIF A-00000000
      28800 Madrid Tel. 910 000 000
      Fecha: 05/12/2026 19:32
      AURICULARES BT SONIDO X200 89,99 A
      4548736132610
      CABLE HDMI 2M 12,50 A
      2 x 6,25
      BOLSA GRANDE 0,15 A
      TOTAL EUR 102,64
      TARJETA VISA 102,64
      IVA BASE CUOTA TOTAL
      21% 84,83 17,81 102,64
      Devoluciones en 30 dias con ticket`);
    expect(resumen(l)).toEqual([['Auriculares bt sonido X200', 8999], ['Cable HDMI 2M (2 unidades)', 1250], ['Bolsa grande', 15]]);
    expect(l.tienda).toEqual({ valor: 'Electro Prueba', dudoso: true });
    expect(l.fecha).toEqual({ valor: '2026-12-05', dudoso: false });
    expect(l.total).toBe(10264);
    expect(l.devolucion).toEqual({ dias: 30, texto: 'Devoluciones en 30 dias con ticket' });
    expect(l.avisos).toEqual([]);
    expect(l.online).toBe(false);
  });

  it('nombre en un renglón y precio en el siguiente, con descuento', () => {
    const l = leer(`
      LEROY MERLIN
      14-11-26 12:08 CAJA 07
      DESCRIPCION CANT IMPORTE
      8431234567890
      TALADRO PERCUTOR 18V
      1 x 89,95 89,95
      JUEGO BROCAS 15 PZ 2 x 9,99 19,98
      DTO CLUB -5,00
      TOTAL A PAGAR 104,93 €
      EFECTIVO 110,00
      CAMBIO 5,07`);
    expect(resumen(l)).toEqual([['Taladro percutor 18V', 8995], ['Juego brocas 15 pz (2 unidades)', 1498]]);
    expect(l.tienda).toEqual({ valor: 'Leroy Merlin', dudoso: false });
    expect(l.fecha?.valor).toBe('2026-11-14');
  });

  it('número de serie', () => {
    const l = leer('Tienda Uno\nLAVADORA 8KG LV8 379,00\nN/S: LV80024417X\nTOTAL 379,00');
    expect(l.productos[0].serie).toBe('LV80024417X');
  });

  it('una coma perdida se recupera si así cuadra el total', () => {
    const l = leer('LIBRERIA EL FARO\nLAMPARA LECTURA USB 2490\nCUADERNO 6,50\nTOTAL 31,40');
    expect(resumen(l)).toEqual([['Lámpara lectura USB', 2490], ['Cuaderno', 650]]);
    expect(l.productos[0].dudoso).toBe(true);
    // Si no cuadra, no se inventa un precio.
    expect(resumen(leer('LIBRERIA EL FARO\nLAMPARA MODELO 2490\nCUADERNO 6,50\nTOTAL 6,50'))).toEqual([['Cuaderno', 650]]);
  });

  it('cantidades con decimales, precio de una unidad debajo y pago antes del total', () => {
    const l = leer(`
      FERRETERIA RUIZ
      Uds Concepto Precio Total
      1,00 Sierra calar 65,00 65,00
      3,00 Hoja sierra 4,20 12,60
      2 BOMBILLA LED 5,98
      2,99
      TARJETA 83,58`);
    expect(resumen(l)).toEqual([['Sierra calar', 6500], ['Hoja sierra (3 unidades)', 1260], ['Bombilla LED (2 unidades)', 598]]);
    expect([l.total, l.cuadra]).toEqual([8358, true]);
  });

  it('número de la carta delante del nombre, y un importe mal leído que se corrige con la cuenta', () => {
    const l = leer(`
      BAR INVENTADO
      Unid Descripcion Precio Total
      2 REFRESCO COLA 2,00 4,00
      4 16. TAPA TORTILLA 1.50 56,00
      1 ZUMO 2,3U 2,30
      TUA Incluido
      Basus Tipa Cunta
      11,18 1O* 1,12
      TOTAL: 12,30 Eur`);
    expect(resumen(l)).toEqual([['Refresco cola (2 unidades)', 400], ['Tapa tortilla (4 unidades)', 600], ['Zumo', 230]]);
    expect(l.productos[1].dudoso).toBe(true);
  });

  it('un renglón del IVA que se cuela al final se descarta si así cuadra', () => {
    expect(resumen(leer('TIENDA\nSILLA 45,00\nMESA 90,00\nBasus Tipa Cunta\n111,57 1O* 23,43\nTOTAL 135,00'))).toEqual([['Silla', 4500], ['Mesa', 9000]]);
  });

  it('un euro leído como cifra solo se corrige si cuadra', () => {
    expect(resumen(leer('TIENDA\nFUNDA AZUL 19,999\nTOTAL 19,99'))).toEqual([['Funda azul', 1999]]);
    expect(leer('TIENDA\nFUNDA AZUL 19,999\nTOTAL 25,00').cuadra).toBe(false);
  });

  it('avisa si los productos no suman el total', () => {
    expect(leer('TIENDA\nSILLA 45,00\nTOTAL 95,00').avisos[0]).toContain('suman 45,00 € y el total es 95,00 €');
  });

  it('sin productos reconocibles, deja el total sin nombre', () => {
    const l = leer('TIENDA\nTOTAL 95,00');
    expect(l.productos).toEqual([{ nombre: '', centimos: 9500, serie: '', dudoso: true, dudas: [] }]);
  });

  it('un renglón que no es una compra no inventa nada', () => {
    const l = leer('hola\nqué tal');
    expect(l.productos).toEqual([]);
    expect(l.fecha).toBeNull();
    expect(l.total).toBeNull();
    expect(leer(' ').tienda).toBeNull();
  });
});

describe('fechas', () => {
  const fecha = (t: string) => leer(`TIENDA\n${t}`).fecha?.valor;
  it.each([
    ['05/12/2026', '2026-12-05'],
    ['5-1-26 10:22', '2026-01-05'],
    ['20.12.2026', '2026-12-20'],
    ['2026-03-09 08:00', '2026-03-09'],
    ['3 de octubre de 2026', '2026-10-03'],
    ['12 dic. 2026', '2026-12-12'],
    ['O5/12/2O26', '2026-12-05'],
  ])('%s', (t, f) => expect(fecha(t)).toBe(f));
  it('ni futuras, ni imposibles, ni precios o teléfonos', () => {
    for (const t of ['24/12/2026', '31/02/2026', '12.50.26', 'Tel 91-10-2026-33', 'IP 10.12.20.26']) expect(fecha(t)).toBeUndefined();
  });
  it('prefiere la de compra a la de devolución', () => {
    expect(fecha('Cambios hasta el 20/12/2026\nFecha: 01/12/2026')).toBe('2026-12-01');
    expect(fecha('Fecha de la factura 12 diciembre 2026\nFecha del pedido 10 diciembre 2026')).toBe('2026-12-10');
  });
});

describe('tienda', () => {
  it('reconoce las conocidas por la web y con una letra mal leída', () => {
    expect(leer('l0g0\nwww.pccomponentes.com').tienda?.valor).toBe('PcComponentes');
    expect(leer('DECATHL0N\nGetafe').tienda).toEqual({ valor: 'Decathlon', dudoso: true });
  });
  it('una marca de producto no es la tienda', () => {
    expect(leer('MUEBLES RIO\nx\ny\nz\nFUNDA PARA APPLE 9,99').tienda?.valor).toBe('Muebles Rio');
  });
  it('usa las tiendas donde ya has comprado', () => {
    expect(leer('*** \nFERRETERIA LA TUERCA GETAFE', { tiendas: ['Ferretería La Tuerca'] }).tienda).toEqual({ valor: 'Ferretería La Tuerca', dudoso: false });
  });
});

describe('condiciones y tarjeta', () => {
  it('si el ticket habla de varios plazos, no elige', () => {
    expect(leer('TIENDA\nDevoluciones: 30 días\nCambios: 60 días').devolucion).toBeNull();
    expect(leer('TIENDA\nEntrega en 5 días').devolucion).toBeNull();
  });
  it('avisa de un número de tarjeta entero, no de uno tapado', () => {
    expect(leer('TIENDA\nVISA 4111 1111 1111 1111').tarjeta).toBe(true);
    expect(leer('TIENDA\nVISA **** **** **** 1111').tarjeta).toBe(false);
  });
});

it('factura en PDF: nombre en varios renglones, precio sin IVA y pedido', () => {
  const l = leer(`
    Vendido por Tienda Inventada S.L.
    Fecha del pedido 10 diciembre 2026
    Número del pedido 000-1111111
    Descripción Cant. Precio sin IVA
    Aspirador sin cable con dos baterías y 1 100,00 €
    soporte de pared, color gris
    ASIN: B0TEST0000
    Total 121,00 €`, { pdf: true });
  expect(l.productos.map((p) => p.centimos)).toEqual([12100]);
  expect(l.productos[0].nombre).toContain('soporte de pared');
  expect(l.avisos[0]).toContain('sin IVA');
  expect(l.online).toBe(true);
  expect(l.fecha?.valor).toBe('2026-12-10');
  expect(l.tienda?.valor).toBe('Tienda Inventada');
});

describe('renglones', () => {
  const p = (texto: string, x0: number, y0: number) => ({ texto, x0, y0, x1: x0 + texto.length * 10, y1: y0 + 20, confianza: 90 });
  it('junta el nombre con su precio aunque el papel esté algo torcido', () => {
    const l = enLineas([p('9,99', 400, 108), p('CABLE', 10, 100), p('HDMI', 80, 102), p('6,50', 400, 148), p('LAPIZ', 10, 140)]);
    expect(l.map((x) => x.texto)).toEqual(['CABLE HDMI 9,99', 'LAPIZ 6,50']);
  });
  it('dos fotos que se solapan no repiten productos', () => {
    const a = lineas('TIENDA EJEMPLO\nSILLA PLEGABLE 45,00\nMESA GRANDE 90,00\nLAMPARA 12,00');
    const b = lineas('MESA GRANDE 9O,00\nLAMPARA 12,00\nTOTAL 147,00');
    expect(unirPaginas([a, b]).map((x) => x.texto)).toEqual([...a.map((x) => x.texto), 'TOTAL 147,00']);
  });
});

it('enMinusculas respeta modelos y siglas', () => {
  expect(enMinusculas('TV LED 55 X90K SMART')).toBe('TV LED 55 X90K smart');
  expect(enMinusculas('Silla Alta')).toBe('Silla Alta');
});

describe('pasar los datos a la compra', () => {
  const l = leer('LEROY MERLIN\n05/12/2026\nTALADRO 89,95\nBOLSA 0,15\nTOTAL 90,10\nDevoluciones: 90 días');
  it('no cambia lo ya escrito ni las condiciones sin permiso', () => {
    const c = { ...compraVacia(hoy), tienda: 'Otra' };
    const e = eleccionInicial(l, c, true);
    expect(e).toEqual({ tienda: false, fecha: false, online: false, devolucion: false, productos: [true, false], sinCorregir: [false, false], tiendaSinCorregir: false });
    const { compra: x } = aplicar(l, e, c);
    expect([x.tienda, x.fecha, x.condiciones.devolucion.tipo]).toEqual(['Otra', hoy, 'desconocida']);
    expect(x.productos.map((p) => p.nombre)).toEqual(['Taladro']);
    expect(x.productos[0].id).toBe(c.productos[0].id);
    expect(c.productos[0].nombre).toBe('');
  });
  it('no vuelve a marcar lo que ya está', () => {
    const { compra: c } = aplicar(l, { tienda: true, fecha: true, online: false, devolucion: true, productos: [true, false], sinCorregir: [false, false], tiendaSinCorregir: false }, compraVacia(hoy));
    expect(c.condiciones).toMatchObject({ devolucion: { tipo: 'dias', dias: 90 }, texto: 'Devoluciones: 90 días', consultadas: '2026-12-05' });
    expect(eleccionInicial(l, c, true).productos).toEqual([false, false]);
  });
});

it.each([
  ['una mesa lisa', () => 70],
  // Una tela a rayas parece renglones de letra.
  ['una tela con trama', (x: number, y: number) => (y % 8 < 4 ? 70 : 165) + ((x * 31 + y * 17) % 23) - 11],
])('la limpieza separa el papel de %s y mide la inclinación', (_, mesa) => {
  const ancho = 900, alto = 1200;
  const datos = Uint8ClampedArray.from({ length: ancho * alto }, (_, i) => mesa(i % ancho, Math.floor(i / ancho)));
  const r = (4 * Math.PI) / 180;
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const u = (x - 450) * Math.cos(r) + (y - 600) * Math.sin(r);
      const v = -(x - 450) * Math.sin(r) + (y - 600) * Math.cos(r);
      if (Math.abs(u) > 280 || Math.abs(v) > 420) continue;
      // Papel con sombra hacia la derecha, y renglones de «letras».
      const luz = 240 - (u + 280) * 0.2;
      const fila = ((v % 30) + 30) % 30;
      datos[y * ancho + x] = Math.abs(u) < 230 && fila < 12 && (((u % 14) + 14) % 14) < 9 ? luz * 0.35 : luz;
    }
  const g = limpiar({ datos, ancho, alto });
  expect(g.ancho).toBeLessThan(620);
  expect(postura(g).letra).toBeGreaterThan(8);
  expect(postura(g).letra).toBeLessThan(18);
  expect(g.datos[0]).toBe(255);
  expect(Math.min(...g.datos.slice(0, 5000))).toBeGreaterThanOrEqual(0);
  expect(postura(g).dePie).toBeCloseTo(4, 0);
});
