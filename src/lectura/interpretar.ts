/**
 * Saca los datos de una compra de los renglones de un ticket o una factura.
 * Son reglas escritas a mano: se equivocan, por eso nada de esto se guarda sin revisarlo.
 */
import type { Aprendido } from '../datos/aprendido';
import { pareceTarjeta, normalizar } from '../datos/texto';
import { esFecha, type Fecha } from '../reglas/fechas';
import { corregirNombre, corregirTienda } from './corregir';
import { distancia, huella, type Linea } from './lineas';
import catalogo from './tiendas.json';

export interface ProductoLeido {
  nombre: string;
  centimos: number | null;
  serie: string;
  /** Se lee mal o falta algo: conviene mirarlo. */
  dudoso: boolean;
  /** Palabras del nombre que no están claras. */
  dudas: string[];
  /** Tal como se leyó, si la app ha corregido el nombre. */
  crudo?: string;
}

export interface Lectura {
  tienda: { valor: string; dudoso: boolean; crudo?: string } | null;
  fecha: { valor: Fecha; dudoso: boolean } | null;
  productos: ProductoLeido[];
  total: number | null;
  /** El ticket menciona un pedido o un envío. */
  online: boolean;
  /** Plazo de devolución impreso en el propio ticket, con la frase de donde sale. */
  devolucion: { dias: number; texto: string } | null;
  /** Hay un número de tarjeta entero a la vista. */
  tarjeta: boolean;
  avisos: string[];
  /** La suma de los productos da el total. Es la mejor señal de que se ha leído bien. */
  cuadra: boolean;
}

// ---------- Importes ----------

/** Un precio con sus céntimos: 1.234,56, 1234.56, 12,95 €, -3,00. Admite que el OCR ponga O o U por 0 y l por 1. */
const IMPORTE = /(?<![\p{L}\d.,])(-\s?)?((?:[\dOo]{1,3}(?:\.[\dOo]{3})+|[\dOolI]{1,6})\s?[,.]\s?[\dOo](?:[\dOo]|U(?!\p{L})))(?![\dOo%]|[.,]\d)\s?(-(?!\s?\d))?\s*(?:€|EUR(?:OS)?\b|\([a-z]\)|[A-Z]\b(?!\s*\p{L})|\*)?/gu;

interface Importe {
  centimos: number;
  desde: number;
  hasta: number;
  /** El OCR se ha comido la coma: «799€» por «7,99€». */
  sinComa?: boolean;
}

function importes(texto: string): Importe[] {
  const salida: Importe[] = [];
  for (const m of texto.matchAll(IMPORTE)) {
    const crudo = m[2];
    if (!/\d/.test(crudo)) continue;
    const cifras = crudo.replace(/[OoU]/g, '0').replace(/[lI]/g, '1').replace(/\D/g, '');
    const signo = m[1] || m[3] ? -1 : 1;
    salida.push({ centimos: signo * Number(cifras), desde: m.index, hasta: m.index + m[0].length });
  }
  if (!salida.length) {
    const m = /(?<![\p{L}\d.,])(\d{3,6})\s?€/u.exec(texto);
    if (m) salida.push({ centimos: Number(m[1]), desde: m.index, hasta: m.index + m[0].length, sinComa: true });
  }
  return salida;
}

/** Un número final que podría ser un precio mal leído. Solo vale si así cuadra el total. */
function posiblePrecio(texto: string): Importe | null {
  // «19,999»: el símbolo del euro leído como otra cifra.
  const euro = /(?<![\d.,])(\d{1,4})\s?[.,]\s?(\d{2})\d\s?€?\s*$/.exec(texto);
  if (euro) return { centimos: Number(euro[1] + euro[2]), desde: euro.index, hasta: texto.length, sinComa: true };
  // «LAMPARA USB 2490»: se ha perdido la coma.
  const m = /\s(\d{3,6})\s*$/.exec(texto);
  return m && { centimos: Number(m[1]), desde: m.index, hasta: texto.length, sinComa: true };
}

// ---------- Fechas ----------

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const FECHA_NUMERO = /(?<![\d/.-])([\dO]{1,2})\s?([/.-])\s?([\dO]{1,2})\s?\2\s?((?:2[\dO])?[\dO]{2})(?![\d/-]|[.,]\d)/g;
const FECHA_ISO = /(?<!\d)(2[\dO]{3})[-/](\d{2})[-/](\d{2})(?!\d)/g;
const FECHA_MES = /(?<!\d)(\d{1,2})[\s./-]*(?:de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*[\s./-]*(?:del?\s+)?(20\d{2}|\d{2})(?!\d)/g;

function fechasDe(texto: string): Fecha[] {
  const t = normalizar(texto);
  const crear = (a: string, m: string | number, d: string) => {
    const n = (x: string | number) => Number(String(x).replace(/o/gi, '0'));
    const anio = n(a) < 100 ? 2000 + n(a) : n(a);
    return `${anio}-${String(n(m)).padStart(2, '0')}-${String(n(d)).padStart(2, '0')}`;
  };
  return [
    ...[...texto.matchAll(FECHA_ISO)].map((m) => crear(m[1], m[2], m[3])),
    ...[...texto.matchAll(FECHA_NUMERO)].map((m) => crear(m[4], m[3], m[1])),
    ...[...t.matchAll(FECHA_MES)].map((m) => crear(m[3], m[2] === 'set' ? 9 : MESES.indexOf(m[2]) + 1, m[1])),
  ].filter(esFecha);
}

function buscarFecha(lineas: Linea[], hoy: Fecha): Lectura['fecha'] {
  const votos = new Map<Fecha, number>();
  let mejor: { valor: Fecha; puntos: number; confianza: number } | null = null;
  lineas.forEach((l, i) => {
    const t = normalizar(l.texto);
    const antes = normalizar(lineas[i - 1]?.texto ?? '');
    for (const f of fechasDe(l.texto)) {
      if (f > hoy || Number(f.slice(0, 4)) < Number(hoy.slice(0, 4)) - 15) continue;
      votos.set(f, (votos.get(f) ?? 0) + 1);
      let puntos = 1 + votos.get(f)! * 0.5;
      if (/(?<!\d)\d{1,2}[:.]\d{2}(?::\d{2})?(?!\d)/.test(l.texto.replace(FECHA_NUMERO, ' '))) puntos += 2;
      const pista = /fecha|compra|pedido|factura|emision/;
      if (pista.test(t)) puntos += 3;
      else if (pista.test(antes) && !fechasDe(antes).length) puntos += 2;
      if (/pedido|compra/.test(t)) puntos += 1;
      if (/hasta|validez|valid[oa]|caduc|devol|cambio|vencim|entrega|envio|nacim|ley|decreto|inscri|autoriz/.test(t)) puntos -= 4;
      if (!mejor || puntos > mejor.puntos) mejor = { valor: f, puntos, confianza: l.confianza };
    }
  });
  const m = mejor as { valor: Fecha; puntos: number; confianza: number } | null;
  return m && { valor: m.valor, dudoso: m.confianza < 65 || m.puntos < 1 };
}

// ---------- Tienda ----------

const SOCIEDAD = /[\s,]+(?:s\.?\s?l\.?\s?u?|s\.?\s?a\.?\s?u?|s\.?\s?coop|c\.?\s?b|s\.?\s?l\.?\s?l)\.?(?=\s|$|,|-|\/)/i;
const NO_ES_TIENDA = /factura|ticket|tique|recibo|simplificad|duplicado|copia|cliente|telef|\btel\b|\btlf|\bcif\b|\bnif\b|n\.i\.f|c\.i\.f|\bc\/|\bcalle\b|\bavda|\bavenida|\bplaza\b|\bpza|\bctra|carretera|poligono|centro comercial|c\.c\.|www|http|@|bienvenid|gracias|fecha|hora|caja|vendedor|le atend|atendid|\b\d{5}\b|pedido|numero|horario|descripcion|articulo/;

function limpiarNombre(t: string): string {
  return t.replace(/^[^\p{L}\d]+|[^\p{L}\d.)]+$/gu, '').replace(/\s+/g, ' ').trim();
}

/** De TODO MAYÚSCULAS a Texto normal. Respeta modelos como X200 y siglas con números. */
export function enMinusculas(t: string): string {
  const letras = t.replace(/[^\p{L}]/gu, '');
  if (letras.length < 4 || letras !== letras.toUpperCase()) return t;
  const bajo = t.split(' ').map((p) => (/\d/.test(p) || /^(?:TV|USB|LED|HDMI|SSD|PC|PS|SD|XL|XXL|WC|DVD|CD|OLED|QLED|UHD|HD)$/.test(p) ? p : p.toLowerCase())).join(' ');
  return bajo.charAt(0).toUpperCase() + bajo.slice(1);
}

function buscarTienda(lineas: Linea[], propias: string[]): Lectura['tienda'] {
  const textos = lineas.map((l) => ` ${normalizar(l.texto).replace(/[^\p{L}\d]+/gu, ' ').trim()} `);
  const conocidas = [
    ...propias.map((nombre) => ({ nombre, formas: [nombre], marca: false })),
    ...catalogo.tiendas.map((t) => ({ nombre: t.nombre, formas: [t.nombre, ...((t as { tambien?: string[] }).tambien ?? [])], marca: !!(t as { marca?: boolean }).marca })),
  ];
  let mejor: { nombre: string; puntos: number; dudoso: boolean } | null = null;
  for (const c of conocidas) {
    for (const forma of c.formas) {
      const f = normalizar(forma).replace(/[^\p{L}\d]+/gu, ' ').trim();
      if (f.length < 3) continue;
      textos.forEach((t, i) => {
        const arriba = i < 6;
        const sociedad = SOCIEDAD.test(lineas[i].texto);
        const web = normalizar(lineas[i].texto).includes(`${f.replace(/ /g, '')}.`) && /www|\.es|\.com|@/.test(lineas[i].texto.toLowerCase());
        const exacta = t.includes(` ${f} `) || web;
        // Una letra mal leída solo se perdona en nombres largos y al principio.
        const casi = !exacta && arriba && f.length >= 6 && t.trim().length < f.length + 14 && trozos(t.trim(), f).some((x) => distancia(x, f) <= (f.length >= 9 ? 2 : 1));
        if (!exacta && !casi) return;
        if (c.marca && !(i < 4 || sociedad || web)) return;
        const puntos = (exacta ? 4 : 2) + (arriba ? 3 : 0) + (sociedad || web ? 3 : 0) + f.length / 20 - i / 1000;
        if (!mejor || puntos > mejor.puntos) mejor = { nombre: c.nombre, puntos, dudoso: casi };
      });
    }
  }
  const m = mejor as { nombre: string; puntos: number; dudoso: boolean } | null;
  if (m) return { valor: m.nombre, dudoso: m.dudoso };

  // No es conocida: el nombre de la empresa, y si no el primer renglón que parezca un nombre.
  const cabecera = lineas.slice(0, 12);
  const empresa = cabecera.find((l) => SOCIEDAD.test(l.texto) && l.confianza >= 50);
  if (empresa) {
    const nombre = limpiarNombre(empresa.texto.slice(0, empresa.texto.search(SOCIEDAD)).replace(/^.*(?:vendido por|raz[oó]n social|empresa)\s*:?/i, ''));
    if (nombre.replace(/[^\p{L}]/gu, '').length >= 3) return { valor: titulo(nombre), dudoso: true };
  }
  const primera = cabecera.slice(0, 6).find((l) => {
    const letras = l.texto.replace(/[^\p{L}]/gu, '').length;
    return letras >= 4 && letras / l.texto.length > 0.6 && l.confianza >= 55 && !NO_ES_TIENDA.test(normalizar(l.texto)) && !importes(l.texto).length;
  });
  return primera ? { valor: titulo(limpiarNombre(primera.texto).replace(/\s\p{L}$/u, '')), dudoso: true } : null;
}

const titulo = (t: string) =>
  t === t.toUpperCase() ? t.toLowerCase().replace(/(?<![\p{L}\d'’])\p{L}/gu, (l) => l.toUpperCase()).replace(/ (De|Del|La|Las|Los|El|Y|En)(?= )/g, (x) => x.toLowerCase()) : t;

function trozos(t: string, f: string): string[] {
  const p = t.split(' ');
  const n = f.split(' ').length;
  return p.map((_, i) => p.slice(i, i + n).join(' ')).concat(p);
}

// ---------- Productos ----------

/** `borroso`: el renglón se lee mal, y puede fallar el nombre o el precio. */
type Hallado = ProductoLeido & { borroso?: boolean };

const SUBTOTAL = /sub\s?-?total|suma|base\s+imp|total\s+(?:sin|neto|bruto|art|prod|unid|lineas|iva|dto|desc|ahorr|base)|\(iva excl|importe neto/;
const TOTAL = /(?<!sub\s?-?)\bt[o0]t[a4][l1i]\b|a pagar|importe total|total factura/;
/** Renglones con precio que no son productos. */
const NO_PRODUCTO = /\biva\b|\bi\.v\.a|\bigic\b|\bipsi\b|\bbase\b|\bcuota\b|efectivo|metalico|a devolver|entregad|recibid|\bcambio\b|devuelt|tarjeta|\bvisa\b|mastercard|maestro|bizum|paypal|contado|\bpago\b|pagado|redonde|puntos|\bsaldo\b|ahorr|financia|\bimporte\b|\bvale\b|cheque|\btel\b|telef|\bfecha\b|\bcapital\b|registro|canon|ecotasa|\braee\b/;
/** El pago va después de todos los productos. */
const PAGO = /^\W*(?:tarjeta|efectivo|metalico|visa|mastercard|bizum|entregado|contado)\b/;
/** Debajo de los productos suele empezar el desglose del IVA, que a veces se lee «IUA» o «TUA». */
const IVA_INCLUIDO = /^\W*(?:\S{2,3}|i\.v\.a\.?)\s+incluid[oa]\W*$/;
const DESCUENTO = /\bdto|descuento|\bdesc\b|promo|cupon|oferta|rebaja|bonific/;
const ENVIO = /gastos de envio|\benvio\b|\bportes\b|transporte|manipulacion/;
const CABECERA_TABLA = /(?:descripcion|articulo|concepto|producto|denominacion).*(?:importe|precio|pvp|p\.?\s?unit|cant|uds|total|euros?)|(?:cant|uds|unid).*(?:descripcion|articulo|concepto|producto)/;
const SERIE = /(?:\b(?:s\s?\/\s?n|n\s?\/\s?s)\b|\bsn\b|n[ºo°.]*\s*(?:de\s+)?serie|num(?:ero)?\.?\s*(?:de\s+)?serie|\bserie\b|\bserial(?:\s*(?:no|number))?|\bimei\b)\s*[:.#nºo°]*\s*([A-Z0-9][A-Z0-9/-]{5,24})(?![A-Z0-9])/i;
const FIN_NOMBRE = /^(?:asin|ref|sku|ean|cod|vendido|condicion|estado|color:|talla|garantia|n[ºo°])/;

const letrasDe = (t: string) => t.replace(/[^\p{L}]/gu, '').length;

function nombreDe(texto: string): string {
  let t = texto
    .replace(/\b\d{1,2}(?:[.,]\d{1,2})?\s?%/g, ' ')
    .replace(/€/g, ' ')
    .replace(/^[^\p{L}\d]+/u, '')
    // Códigos de barras y referencias que van delante del nombre.
    .replace(/^(?:\d{5,14}\s+)+/, '')
    .replace(/^\d{1,3}[.,]?\d{0,3}\s*(?:x|uds?\.?|un\.?)\s+/i, '')
    .replace(/^1\s*(?=\p{L}{3})/u, '')
    .replace(/\s+\d{8,14}$/, '');
  // «14. TAPA»: el número de la carta o de la referencia.
  t = t.replace(/^(\d{1,2}\s+)?\d{1,3}\.\s+(?=\p{L}{3})/u, '$1');
  // «2 x» suelto al final, delante del precio.
  t = t.replace(/\s+\d{1,3}\s*(?:x|uds?\.?|un\.?)?\s*$/i, (m, i: number) => (/x|ud|un/i.test(m) || i > 0 && / {2}/.test(m) ? '' : m));
  // Una letra minúscula suelta al final suele ser una mancha.
  return enMinusculas(limpiarNombre(t).replace(/\s\p{Ll}$/u, '')).slice(0, 120);
}

function buscarProductos(lineas: Linea[], arriesgar: boolean): { productos: Hallado[]; envio: number; rebaja: number } {
  const n = lineas.map((l) => normalizar(l.texto));
  const conPrecio = lineas.map((l) => {
    const ps = importes(l.texto);
    const x = arriesgar && !ps.length && posiblePrecio(l.texto);
    return x ? [x] : ps;
  });
  const inicio = n.findIndex((t, i) => CABECERA_TABLA.test(t) && !conPrecio[i].length) + 1;
  const cierra = (t: string, i: number) => i >= inicio && (TOTAL.test(t) || SUBTOTAL.test(t) || (PAGO.test(t) && conPrecio[i].length > 0) || (IVA_INCLUIDO.test(t) && conPrecio.slice(inicio, i).some((p) => p.length > 0))) && !CABECERA_TABLA.test(t);
  let fin = n.findIndex(cierra);
  if (fin < 0) fin = n.length;

  const productos: Hallado[] = [];
  let envio = 0;
  let rebaja = 0;
  let suelto: { nombre: string; confianza: number; linea: number } | null = null;
  let previo = -9;
  for (let i = inicio; i < fin; i++) {
    const t = n[i];
    const texto = lineas[i].texto;
    const serie = SERIE.exec(texto);
    if (serie && /\d/.test(serie[1]) && productos.length) {
      productos[productos.length - 1].serie ||= serie[1].toUpperCase();
      if (!conPrecio[i].length) continue;
    }
    let ps = conPrecio[i];
    // «3,00 Hoja de sierra 4,20 12,60»: lo primero es la cantidad.
    let decimal = 0;
    if (ps.length > 1 && ps[0].centimos > 0 && ps[0].centimos % 100 === 0 && !letrasDe(texto.slice(0, ps[0].desde)) && letrasDe(texto.slice(ps[0].hasta, ps[1].desde)) >= 3) {
      decimal = ps[0].centimos / 100;
      ps = ps.slice(1);
    }
    if (!ps.length) {
      const util = letrasDe(texto) >= 3 && !NO_ES_TIENDA.test(t) && !NO_PRODUCTO.test(t) && !fechasDe(texto).length && !CABECERA_TABLA.test(t);
      suelto = util ? { nombre: nombreDe(texto), confianza: lineas[i].confianza, linea: i } : null;
      continue;
    }
    const ultimo = ps[ps.length - 1];
    // Una raya del papel puede parecer un signo menos: sin nada antes, no hay qué rebajar.
    const raya = ultimo.centimos < 0 && !productos.length && !DESCUENTO.test(t);
    if (raya) ultimo.centimos = -ultimo.centimos;
    if (ENVIO.test(t)) { envio += Math.max(0, ultimo.centimos); continue; }
    if (ultimo.centimos < 0 || DESCUENTO.test(t) && letrasDe(texto.replace(IMPORTE, '')) < 40 && productos.length) {
      const menos = Math.abs(ultimo.centimos);
      const p = productos[productos.length - 1];
      // La rebaja va pegada a su producto. Si está lejos, es de todo el ticket.
      if (p?.centimos && menos < p.centimos && (previo === i - 1 || (previo === i - 2 && DESCUENTO.test(n[i - 1]))) && !/total|ticket|compra/.test(t)) { p.centimos -= menos; previo = i; }
      else rebaja += menos;
      suelto = null;
      continue;
    }
    if (NO_PRODUCTO.test(t) || ultimo.centimos === 0 || fechasDe(texto).length) { suelto = null; continue; }
    // El nombre es lo que hay antes del primer precio.
    const delante = texto.slice(decimal ? conPrecio[i][0].hasta : 0, ps[0].desde).trim();
    let nombre = nombreDe(delante);
    let confianza = lineas[i].confianza;
    const conCantidad = (decimal || null) ?? /^\s*(\d{1,2})(?=\s*(?:x|uds?\.?|un\.?)?\s)/i.exec(texto)?.[1] ?? /(?:^|\s)(\d{1,2})\s*(?:x|uds?\.?)?\s*$/i.exec(delante)?.[1];
    const cantidad = Number(conCantidad ?? 1);
    let unidades = 1;
    let importe = ultimo.centimos;
    // «1 x 79,99  979,99»: si el importe no casa con la cantidad, se prueba con lo que daría la cuenta.
    const cuenta = ps[0].centimos * cantidad;
    if (arriesgar && ps.length === 2 && conCantidad && cuenta !== importe) {
      importe = cuenta;
      if (cantidad > 1) unidades = cantidad;
    }
    if (ps.length > 1 && cantidad > 1 && cuenta === ultimo.centimos) unidades = cantidad;
    if (unidades > 1) {
      nombre = nombre.replace(new RegExp(`^${cantidad}\\s*(?:x|uds?\\.?)?\\s+`, 'i'), '');
    }
    // «Aspirador 1  129,00  129,00»: la cantidad va entre el nombre y los precios.
    if (ps.length > 1 && cuenta === ultimo.centimos) nombre = nombre.replace(new RegExp(`\\s${cantidad}$`), '');
    if (letrasDe(nombre) < 3) {
      const p = productos[productos.length - 1];
      if (suelto && suelto.linea === i - 1) {
        nombre = suelto.nombre;
        confianza = Math.min(confianza, suelto.confianza);
      } else if (p && previo === i - 1 && ps.length > 1 && p.centimos !== null && (p.centimos === ultimo.centimos || p.centimos === ps[0].centimos)) {
        // Renglón de detalle, «2 x 10,00 = 20,00», debajo de un producto ya leído.
        p.centimos = ultimo.centimos;
        if (unidades > 1) p.nombre += ` (${unidades} unidades)`;
        continue;
      } else if (p && previo === i - 1 && cantidad > 1 && ps[0].centimos * cantidad === p.centimos) {
        p.nombre += ` (${cantidad} unidades)`;
        continue;
      } else if (p && previo === i - 1 && ps[0].centimos * Number(/^(\d{1,2}) \D/.exec(p.nombre)?.[1] ?? 0) === p.centimos) {
        // «2 BOMBILLA 5,98» y debajo el precio de una, 2,99.
        const [, u, resto] = /^(\d+) (.*)$/.exec(p.nombre)!;
        p.nombre = `${resto.charAt(0).toUpperCase()}${resto.slice(1)} (${u} unidades)`;
        continue;
      } else {
        // Un número suelto sin nada que diga qué es.
        suelto = null;
        continue;
      }
    }
    suelto = null;
    nombre = nombre.charAt(0).toUpperCase() + nombre.slice(1);
    productos.push({ nombre: unidades > 1 ? `${nombre} (${unidades} unidades)` : nombre, centimos: importe, serie: '', dudas: [], borroso: confianza < 65, dudoso: raya || !!ultimo.sinComa || importe !== ultimo.centimos });
    previo = i;
  }
  // Si «TOTAL» se ha leído mal, parece un producto que vale lo que todos los demás juntos.
  const ultimoProducto = productos.at(-1);
  if (fin === n.length || PAGO.test(n[fin])) {
    const resto = productos.slice(0, -1).reduce((s, p) => s + (p.centimos ?? 0), 0);
    if (productos.length > 2 && ultimoProducto?.centimos === resto) productos.pop();
  }
  return { productos, envio, rebaja };
}

/** Añade a un nombre lo que sigue en el renglón de debajo. Solo en PDF, donde el texto es exacto. */
function unirNombres(lineas: Linea[]): Linea[] {
  const salida: Linea[] = [];
  let abierta = -1;
  let seguidas = 0;
  let empezado = false;
  for (const original of lineas) {
    let l = original;
    // El precio puede ir centrado en la celda, por debajo del primer renglón del nombre.
    const previa = salida[salida.length - 1];
    const precio = importes(l.texto)[0];
    if (empezado && precio && previa && letrasDe(l.texto.slice(0, precio.desde)) < 3 && letrasDe(previa.texto) >= 3 && !importes(previa.texto).length && !CABECERA_TABLA.test(normalizar(previa.texto)) && !FIN_NOMBRE.test(normalizar(previa.texto))) {
      salida.pop();
      l = { ...l, texto: `${previa.texto} ${l.texto}` };
    }
    const t = normalizar(l.texto);
    const ps = importes(l.texto);
    if (CABECERA_TABLA.test(t)) empezado = true;
    if (ps.length && letrasDe(l.texto.slice(0, ps[0].desde)) >= 3 && empezado && !TOTAL.test(t) && !SUBTOTAL.test(t) && !NO_PRODUCTO.test(t) && !ENVIO.test(t)) {
      abierta = salida.length;
      seguidas = 0;
    } else if (abierta >= 0 && !ps.length && seguidas < 3 && letrasDe(l.texto) >= 2 && !FIN_NOMBRE.test(t) && !SERIE.test(l.texto) && !NO_PRODUCTO.test(t) && !NO_ES_TIENDA.test(t) && !TOTAL.test(t)) {
      const base = salida[abierta];
      const corte = importes(base.texto)[0].desde;
      const [, nombre, cantidad = ''] = /^(.*?)(\s\d{1,3})?$/.exec(base.texto.slice(0, corte).trim())!;
      salida[abierta] = { ...base, texto: `${nombre} ${l.texto.trim()}${cantidad} ${base.texto.slice(corte)}` };
      seguidas++;
      continue;
    } else abierta = -1;
    salida.push(l);
  }
  return salida;
}

/** Los importes que pueden ser el total, del más probable al menos. */
function buscarTotales(lineas: Linea[]): number[] {
  const candidatos: { centimos: number; puntos: number }[] = [];
  lineas.forEach((l, i) => {
    const t = normalizar(l.texto);
    if (!TOTAL.test(t) || /\bbase\b|\bcuota\b/.test(t) || SUBTOTAL.test(t) || CABECERA_TABLA.test(t) && !importes(l.texto).length) return;
    let ps = importes(l.texto);
    // A veces el importe queda en el renglón siguiente.
    if (!ps.length && lineas[i + 1] && letrasDe(lineas[i + 1].texto) <= 4) ps = importes(lineas[i + 1].texto);
    const p = ps.filter((x) => x.centimos > 0).at(-1);
    if (p) candidatos.push({ centimos: p.centimos, puntos: /a pagar|total factura|importe total|iva incl/.test(t) ? 2 : 1 });
  });
  // Si no se lee el total, vale lo pagado con tarjeta.
  lineas.forEach((l) => {
    const p = importes(l.texto).at(-1);
    if (p && p.centimos > 0 && /^\W*(?:tarjeta|visa|mastercard|bizum)\b/.test(normalizar(l.texto))) candidatos.push({ centimos: p.centimos, puntos: 0 });
  });
  candidatos.sort((a, b) => b.puntos - a.puntos || b.centimos - a.centimos);
  return candidatos.map((c) => c.centimos);
}

// ---------- Condiciones y avisos ----------

function buscarDevolucion(lineas: Linea[]): Lectura['devolucion'] {
  const halladas: { dias: number; texto: string }[] = [];
  lineas.forEach((l, i) => {
    const m = /(?<![\d.,])(\d{1,3})\s*d[ií]as/i.exec(l.texto);
    if (!m) return;
    const dias = Number(m[1]);
    const frase = [lineas[i - 1], l, lineas[i + 1]].filter((x) => x && !importes(x.texto).length);
    const habla = (x: Linea) => /devol|devuel|cambi|reembols/.test(normalizar(x.texto));
    if (dias < 1 || dias > 365 || !frase.some(habla)) return;
    halladas.push({ dias, texto: habla(l) ? l.texto : frase.map((x) => x.texto).join(' ') });
  });
  // Si el ticket habla de varios plazos, elegir uno sería adivinar.
  return halladas.length && new Set(halladas.map((h) => h.dias)).size === 1 ? halladas[0] : null;
}

const euros = (c: number) => `${(c / 100).toFixed(2).replace('.', ',')} €`;

export function interpretar(lineasLeidas: Linea[], opciones: { hoy: Fecha; tiendas?: string[]; pdf?: boolean; aprendido?: Aprendido }): Lectura {
  const lineas = opciones.pdf ? unirNombres(lineasLeidas) : lineasLeidas;
  const n = lineas.map((l) => normalizar(l.texto));
  const avisos: string[] = [];
  const totales = buscarTotales(lineas);
  let total = totales[0] ?? null;
  const cuadra = (x: number, n: number) => total !== null && Math.abs(x - total) <= Math.max(2, n);
  const sumar = (ps: ProductoLeido[]) => ps.reduce((s, p) => s + (p.centimos ?? 0), 0);
  /** La suma que da el total del ticket, si alguna lo da: con o sin envío, con o sin descuento. */
  const encaje = (b: ReturnType<typeof buscarProductos>) => {
    const s = sumar(b.productos);
    return [s, s + b.envio, s - b.rebaja, s + b.envio - b.rebaja].findIndex((x) => cuadra(x, b.productos.length));
  };
  let hallado = buscarProductos(lineas, false);
  // Si no cuadra, se prueban otras lecturas. Solo se aceptan si la suma da un total del ticket.
  const otro = buscarProductos(lineas, true);
  // El último puede ser un renglón del IVA que se ha colado.
  const sinUltimo = (b: typeof otro) => ({ ...b, productos: b.productos.length > 1 ? b.productos.slice(0, -1) : b.productos });
  const buena = totales.flatMap((t) => [hallado, otro, sinUltimo(hallado), sinUltimo(otro)].map((b) => ({ t, b }))).find(({ t, b }) => { total = t; return encaje(b) >= 0; });
  total = buena?.t ?? totales[0] ?? null;
  hallado = buena?.b ?? hallado;
  const { productos, envio, rebaja } = hallado;
  if (total !== null && productos.length) {
    const suma = sumar(productos);
    const conIva = (s: number) => Math.round(s * 1.21);
    const e = encaje(hallado);
    if (e >= 2) avisos.push(`Hay un descuento de ${euros(rebaja)} en todo el ticket. No está restado de los precios.`);
    else if (e < 0 && (cuadra(conIva(suma), productos.length) || cuadra(conIva(suma + envio), productos.length))) {
      for (const p of productos) if (p.centimos !== null) p.centimos = conIva(p.centimos);
      avisos.push('Los precios venían sin IVA. Se les ha sumado el 21 %.');
    } else if (e < 0) avisos.push(`Los productos suman ${euros(suma)} y el total es ${euros(total)}. Falta algo o hay un precio mal leído.`);
  }
  if (!productos.length && total !== null) {
    productos.push({ nombre: '', centimos: total, serie: '', dudoso: true, dudas: [] });
    avisos.push('No se distinguen los productos. Se ha puesto el total del ticket.');
  }
  const aprendido = opciones.aprendido ?? {};
  const tienda = buscarTienda(lineas, opciones.tiendas ?? []);
  const nombreBueno = tienda && corregirTienda(tienda.valor, aprendido);
  // La peor vez que se ha leído cada palabra.
  const seguras = new Map<string, number>();
  for (const l of lineas) for (const p of l.palabras ?? []) for (const x of p.texto.match(/[\p{L}\d]+/gu) ?? []) seguras.set(huella(x), Math.min(seguras.get(huella(x)) ?? 100, p.confianza));
  return {
    tienda: tienda && nombreBueno && nombreBueno !== tienda.valor ? { valor: nombreBueno, dudoso: false, crudo: tienda.valor } : tienda,
    fecha: buscarFecha(lineas, opciones.hoy),
    productos: productos.map(({ borroso, ...p }) => {
      if (pareceTarjeta(`${p.nombre} ${p.serie}`)) return { ...p, nombre: '', serie: '', dudoso: true };
      const { nombre, dudas } = corregirNombre(p.nombre, { aprendido, confianza: (x) => seguras.get(huella(x)) ?? 90, exacto: opciones.pdf });
      // Si la suma da el total, los precios están bien: solo quedan por mirar las palabras.
      const dudoso = p.dudoso || dudas.length > 0 || (!!borroso && !buena);
      return { ...p, nombre, dudas, dudoso, ...(normalizar(nombre) !== normalizar(p.nombre) && { crudo: p.nombre }) };
    }),
    total,
    online: n.some((t) => /gastos de envio|direccion de (?:envio|entrega)|compra online|pedido web|(?:n[ºo°.]*|numero)\s*(?:de\s*|del\s*)?pedido/.test(t)),
    devolucion: buscarDevolucion(lineas),
    tarjeta: lineas.some((l) => pareceTarjeta(l.texto)),
    avisos,
    cuadra: total !== null && !!buena,
  };
}
