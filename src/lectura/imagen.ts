/** Prepara la foto de un ticket para el OCR: recorta el papel, quita sombras y lo endereza. */

export interface Gris { datos: Uint8ClampedArray; ancho: number; alto: number }

export function aGris(rgba: Uint8ClampedArray, ancho: number, alto: number): Gris {
  const datos = new Uint8ClampedArray(ancho * alto);
  for (let i = 0, j = 0; i < datos.length; i++, j += 4) datos[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { datos, ancho, alto };
}

/** Umbral de Otsu y lo separados que quedan los dos grupos. */
function otsu(v: Uint8ClampedArray): { umbral: number; distancia: number; claros: number } {
  const h = new Float64Array(256);
  for (const x of v) h[x]++;
  let suma = 0;
  for (let i = 0; i < 256; i++) suma += i * h[i];
  let n0 = 0, s0 = 0, mejor = -1, umbral = 127, distancia = 0, claros = 1;
  for (let i = 0; i < 255; i++) {
    n0 += h[i];
    s0 += i * h[i];
    const n1 = v.length - n0;
    if (!n0 || !n1) continue;
    const d = (suma - s0) / n1 - s0 / n0;
    const entre = n0 * n1 * d * d;
    if (entre > mejor) { mejor = entre; umbral = i; distancia = d; claros = n1 / v.length; }
  }
  return { umbral, distancia, claros };
}

/** Deja el papel blanco y la tinta negra, y quita lo que no es papel. */
export function limpiar(g: Gris): Gris {
  const B = Math.max(8, Math.round(Math.min(g.ancho, g.alto) / 60));
  const w = Math.ceil(g.ancho / B);
  const h = Math.ceil(g.alto / B);
  // Luz del papel en cada cuadrito: un valor alto de su interior, para no contar la tinta.
  const luz = new Uint8ClampedArray(w * h);
  const tinta = new Uint8Array(w * h);
  const liso = new Uint8Array(w * h);
  const cubos = new Uint32Array(64);
  for (let by = 0; by < h; by++)
    for (let bx = 0; bx < w; bx++) {
      cubos.fill(0);
      let n = 0;
      for (let y = by * B; y < Math.min(g.alto, (by + 1) * B); y++)
        for (let x = bx * B; x < Math.min(g.ancho, (bx + 1) * B); x++) { cubos[g.datos[y * g.ancho + x] >> 2]++; n++; }
      let quedan = n * 0.2, k = 63;
      while (k > 0 && (quedan -= cubos[k]) > 0) k--;
      luz[by * w + bx] = k * 4 + 2;
      // El papel es liso: aunque lleve letra, casi todo el cuadrito tiene la misma luz. Una tela o una veta, no.
      let bajo = n * 0.3, k30 = 0;
      while (k30 < k && (bajo -= cubos[k30]) > 0) k30++;
      if (k30 >= k * 0.8 - 2) liso[by * w + bx] = 1;
      // Hay tinta si una parte pequeña del cuadrito es mucho más oscura que el resto.
      let oscuros = 0;
      for (let q = 0; q < Math.min(k * 0.62, k - 10); q++) oscuros += cubos[q];
      if (oscuros > n * 0.02 && oscuros < n * 0.5) tinta[by * w + bx] = 1;
    }

  const papel = buscarPapel(luz, tinta, liso, w, h);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < papel.length; i++)
    if (papel[i]) { const x = i % w, y = (i - x) / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }

  // Fuera del papel se copia la luz del papel vecino, para que el borde no oscurezca lo de dentro.
  const suave = suavizar(luz, papel, w, h);
  const ancho = Math.min(g.ancho, (x1 + 1) * B) - x0 * B;
  const alto = Math.min(g.alto, (y1 + 1) * B) - y0 * B;
  const datos = new Uint8ClampedArray(ancho * alto).fill(255);
  const cuenta = new Uint32Array(256);
  for (let y = 0; y < alto; y++) {
    const gy = Math.min(h - 1.001, Math.max(0, (y + y0 * B) / B - 0.5));
    const fy = Math.floor(gy), ty = gy - fy, fy1 = Math.min(h - 1, fy + 1);
    const by = Math.floor((y + y0 * B) / B);
    // Media casilla hacia fuera: si tampoco es papel, aquí se está viendo el borde de la mesa.
    const vy = Math.floor((y + y0 * B) / B - 0.5) === by ? by + 1 : by - 1;
    for (let x = 0; x < ancho; x++) {
      const px = x + x0 * B;
      const bx = Math.floor(px / B);
      if (!papel[by * w + bx]) continue;
      const vx = Math.floor(px / B - 0.5) === bx ? bx + 1 : bx - 1;
      if ((vx >= 0 && vx < w && !papel[by * w + vx]) || (vy >= 0 && vy < h && !papel[vy * w + bx])) continue;
      const gx = Math.min(w - 1.001, Math.max(0, px / B - 0.5));
      const fx = Math.floor(gx), tx = gx - fx, fx1 = Math.min(w - 1, fx + 1);
      const l = (suave[fy * w + fx] * (1 - tx) + suave[fy * w + fx1] * tx) * (1 - ty) + (suave[fy1 * w + fx] * (1 - tx) + suave[fy1 * w + fx1] * tx) * ty;
      const v = Math.min(255, (g.datos[(y + y0 * B) * g.ancho + px] * 255) / Math.max(1, l));
      datos[y * ancho + x] = v;
      cuenta[v | 0]++;
    }
  }
  // La tinta de los tickets térmicos se va aclarando: se estira hasta que sea negra.
  const total = cuenta.reduce((a, b) => a + b, 0);
  let negro = 0;
  for (let n = 0; negro < 160 && (n += cuenta[negro]) < total * 0.015;) negro++;
  const blanco = 235;
  for (let i = 0; i < datos.length; i++) datos[i] = ((datos[i] - negro) * 255) / (blanco - negro);
  return recortar({ datos, ancho, alto });
}

/** Quita los márgenes en blanco: cuanto más llene la letra, más se puede ampliar. */
function recortar(g: Gris): Gris {
  const veces = Math.max(1, Math.round(Math.sqrt((g.ancho * g.alto) / 1_200_000)));
  const p = veces > 1 ? reducir(g, veces) : g;
  const tinta = buscarTinta(p);
  const filas = new Uint32Array(p.alto);
  const columnas = new Uint32Array(p.ancho);
  for (let y = 0; y < p.alto; y++) for (let x = 0; x < p.ancho; x++) if (tinta[y * p.ancho + x]) { filas[y]++; columnas[x]++; }
  const limites = (v: Uint32Array, tope: number) => {
    // Se mira de 8 en 8, para no contar motas sueltas.
    const con = (i: number) => { let s = 0; for (let k = i; k < Math.min(v.length, i + 8); k++) s += v[k]; return s >= 12; };
    let a = 0, b = v.length;
    while (a < v.length && !con(a)) a += 4;
    while (b > a && !con(Math.max(0, b - 8))) b -= 4;
    const margen = Math.round(p.ancho * 0.02) + 8;
    return b - a < 40 ? [0, tope] : [Math.max(0, a - margen) * veces, Math.min(tope, (b + margen) * veces)];
  };
  const [x0, x1] = limites(columnas, g.ancho);
  const [y0, y1] = limites(filas, g.alto);
  const datos = new Uint8ClampedArray((x1 - x0) * (y1 - y0));
  for (let y = y0; y < y1; y++) datos.set(g.datos.subarray(y * g.ancho + x0, y * g.ancho + x1), (y - y0) * (x1 - x0));
  return { datos, ancho: x1 - x0, alto: y1 - y0 };
}

/**
 * Qué cuadritos son papel: la zona con más letra, sin cruzar bordes bruscos.
 * Una sombra cambia la luz poco a poco; el borde del papel, de golpe.
 * Si no se distingue de la mesa, se toma toda la foto.
 */
function buscarPapel(luz: Uint8ClampedArray, tinta: Uint8Array, liso: Uint8Array, w: number, h: number): Uint8Array {
  const { umbral, distancia, claros } = otsu(luz);
  let zona: ReturnType<typeof zonaConLetra> = null;
  // Se empieza permitiendo sombras fuertes. Si así se cuela la mesa, se exige más.
  for (const minimo of [0.84, 0.88, 0.92]) {
    zona = zonaConLetra(luz, tinta, w, h, (a, b) => liso[a] > 0 && liso[b] > 0 && Math.min(luz[a], luz[b]) > Math.max(luz[a], luz[b]) * minimo);
    if (!zona || zona.parte < 0.9) break;
  }
  if (!zona || zona.parte >= 0.9) zona = distancia > 45 && claros > 0.06 ? zonaConLetra(luz, tinta, w, h, (a, b) => luz[a] > umbral && luz[b] > umbral) : null;
  if (!zona || zona.parte < 0.05) return new Uint8Array(w * h).fill(1);
  const papel = new Uint8Array(w * h);
  // Se rellena cada fila entre sus extremos: dentro puede haber logotipos o códigos muy oscuros.
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (zona.dentro[y * w + x]) { if (a < 0) a = x; b = x; }
    if (a >= 0) papel.fill(1, y * w + a, y * w + b + 1);
  }
  return papel;
}

function zonaConLetra(luz: Uint8ClampedArray, tinta: Uint8Array, w: number, h: number, juntos: (a: number, b: number) => boolean): { dentro: Uint8Array; parte: number } | null {
  const marca = new Int32Array(w * h).fill(-1);
  let mejor = -1, letra = 0, tamano = 0, n = 0;
  for (let i = 0; i < marca.length; i++) {
    if (marca[i] >= 0) continue;
    const pila = [i];
    let cuantos = 0, conLetra = 0, claridad = 0;
    marca[i] = n;
    while (pila.length) {
      const j = pila.pop()!;
      cuantos++;
      conLetra += tinta[j];
      claridad += luz[j];
      const x = j % w;
      for (const k of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w])
        if (k >= 0 && k < marca.length && marca[k] < 0 && juntos(j, k)) { marca[k] = n; pila.push(k); }
    }
    // A igual letra, el papel es lo más claro: así la veta de una mesa oscura no gana.
    const nota = conLetra * (claridad / cuantos) ** 2;
    if (nota > letra) { letra = nota; mejor = n; tamano = cuantos; }
    n++;
  }
  if (mejor < 0) return null;
  return { dentro: Uint8Array.from(marca, (m) => (m === mejor ? 1 : 0)), parte: tamano / marca.length };
}

/** La luz del papel sin la tinta. */
function suavizar(luz: Uint8ClampedArray, papel: Uint8Array, w: number, h: number): Float32Array {
  const vecinos = (v: Float32Array, radio: number, f: (a: number, b: number) => number, inicio: number) => {
    const salida = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let m = inicio;
        for (let b = Math.max(0, y - radio); b <= Math.min(h - 1, y + radio); b++)
          for (let a = Math.max(0, x - radio); a <= Math.min(w - 1, x + radio); a++) if (v[b * w + a]) m = f(m, v[b * w + a]);
        salida[y * w + x] = m === inicio ? 0 : m;
      }
    return salida;
  };
  // Un cuadrito mucho más oscuro que los de alrededor es tinta (un logotipo), no sombra. Con el máximo cercano
  // y luego el mínimo desaparece, y el borde de una sombra se queda en su sitio.
  const base = Float32Array.from(luz, (l, i) => (papel[i] ? l : 0));
  const sinTinta = vecinos(vecinos(base, 2, Math.max, 0), 2, Math.min, Infinity);
  const suma = vecinos(sinTinta, 1, (a, b) => a + b, 0);
  const cuantos = vecinos(sinTinta.map((v) => (v ? 1 : 0)), 1, (a, b) => a + b, 0);
  return suma.map((v, i) => (cuantos[i] ? v / cuantos[i] : 255));
}

/** Qué píxeles son tinta: los bastante más oscuros que lo que tienen alrededor, aunque la letra esté gastada. */
function buscarTinta({ datos, ancho, alto }: Gris): Uint8Array {
  const R = 20;
  const W = ancho + 1;
  const suma = new Float64Array(W * (alto + 1));
  for (let y = 0; y < alto; y++) {
    let fila = 0;
    for (let x = 0; x < ancho; x++) {
      fila += datos[y * ancho + x];
      suma[(y + 1) * W + x + 1] = suma[y * W + x + 1] + fila;
    }
  }
  const tinta = new Uint8Array(datos.length);
  for (let y = 0; y < alto; y++) {
    const a = Math.max(0, y - R), b = Math.min(alto, y + R + 1);
    for (let x = 0; x < ancho; x++) {
      const c = Math.max(0, x - R), d = Math.min(ancho, x + R + 1);
      const media = (suma[b * W + d] - suma[a * W + d] - suma[b * W + c] + suma[a * W + c]) / ((b - a) * (d - c));
      const v = datos[y * ancho + x];
      if (v < media - 42 || v < 60) tinta[y * ancho + x] = 1;
    }
  }
  return tinta;
}

interface Letra {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Gris medio de su tinta. */
  gris: number;
}

/** Las manchas de tinta con forma de letra. Fuera quedan las motas, las rayas, los logotipos y los códigos de barras. */
function letras(g: Gris): Letra[] {
  const { ancho, alto } = g;
  const tinta = buscarTinta(g);
  const visto = new Uint8Array(tinta.length);
  const salida: Letra[] = [];
  const pila: number[] = [];
  const mirar = (j: number) => { if (!visto[j] && tinta[j]) { visto[j] = 1; pila.push(j); } };
  for (let i = 0; i < tinta.length; i++) {
    if (visto[i] || !tinta[i]) continue;
    let x0 = ancho, x1 = 0, y0 = alto, y1 = 0, n = 0, suma = 0;
    mirar(i);
    while (pila.length) {
      const j = pila.pop()!;
      const x = j % ancho, y = (j - x) / ancho;
      n++;
      suma += g.datos[j];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0) mirar(j - 1);
      if (x < ancho - 1) mirar(j + 1);
      if (y > 0) mirar(j - ancho);
      if (y < alto - 1) mirar(j + ancho);
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const mayor = Math.max(w, h);
    if (mayor >= 7 && mayor < Math.max(ancho, alto) / 10 && Math.min(w, h) > mayor * 0.25 && n > w * h * 0.12 && (mayor < 20 || n < w * h * 0.72)) salida.push({ x0, x1, y0, y1, gris: suma / n });
  }
  return salida;
}

export interface Postura {
  /** Grados que está torcido el texto, entre -15 y 15, si el papel está de pie. */
  dePie: number;
  /** Lo mismo si está tumbado. */
  tumbado: number;
  /** Alto habitual de una letra, en píxeles. Null si no hay bastantes para saberlo. */
  letra: number | null;
  /** Gris habitual de la letra. La de un ticket gastado queda lejos del negro. */
  gris: number;
}

/** Mide el texto por sus letras: con el papel recto, las de un renglón empiezan y acaban a la misma altura. */
export function postura(grande: Gris): Postura {
  // En una foto con mucho detalle, la letra matricial son puntos sueltos: al reducirla se juntan.
  const veces = Math.max(1, Math.round(Math.sqrt((grande.ancho * grande.alto) / 1_200_000)));
  const p = medir(veces > 1 ? reducir(grande, veces) : grande);
  return { ...p, letra: p.letra && p.letra * veces };
}

function reducir(g: Gris, veces: number): Gris {
  const ancho = Math.floor(g.ancho / veces), alto = Math.floor(g.alto / veces);
  const datos = new Uint8ClampedArray(ancho * alto);
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      let s = 0;
      for (let dy = 0; dy < veces; dy++) for (let dx = 0; dx < veces; dx++) s += g.datos[(y * veces + dy) * g.ancho + x * veces + dx];
      datos[y * ancho + x] = s / (veces * veces);
    }
  return { datos, ancho, alto };
}

function medir(g: Gris): Postura {
  let ls = letras(g);
  if (ls.length < 25) return { dePie: 0, tumbado: 0, letra: null, gris: 0 };
  // Cuentan más las grandes: una letra gastada se rompe en trozos pequeños.
  const mayor = (l: Letra) => Math.max(l.y1 - l.y0, l.x1 - l.x0) + 1;
  const habitual = () => {
    const altos = ls.map(mayor).sort((a, b) => a - b);
    let falta = altos.reduce((a, b) => a + b, 0) / 2;
    return altos.find((h) => (falta -= h) <= 0)!;
  };
  let letra = habitual();
  // Con letras así cabrían menos de 15 en un renglón: son restos de un código de barras o un logotipo.
  while (letra > Math.min(g.ancho, g.alto) / 15) {
    const menores = ls.filter((l) => mayor(l) < letra * 0.8);
    if (menores.length < 25) break;
    ls = menores;
    letra = habitual();
  }
  const enteras = ls.filter((l) => mayor(l) > letra * 0.6);
  const paso = Math.max(1, letra / 8);

  const buscar = (deLado: boolean) => {
    const puntos = enteras.flatMap((l) => (deLado ? [[(l.y0 + l.y1) / 2, -l.x0], [(l.y0 + l.y1) / 2, -l.x1]] : [[(l.x0 + l.x1) / 2, l.y0], [(l.x0 + l.x1) / 2, l.y1]]));
    const nota = (grados: number) => {
      const r = (grados * Math.PI) / 180;
      const s = Math.sin(r), c = Math.cos(r);
      const filas = new Map<number, number>();
      for (const [x, y] of puntos) {
        const f = Math.round((y * c - x * s) / paso);
        filas.set(f, (filas.get(f) ?? 0) + 1);
      }
      let t = 0;
      for (const n of filas.values()) t += n * n;
      return t;
    };
    let mejor = 0, valor = nota(0) * 1.02;
    for (let a = -15; a <= 15; a += 0.5) { const v = nota(a); if (v > valor) { valor = v; mejor = a; } }
    for (const a of [mejor - 0.25, mejor + 0.25]) { const v = nota(a); if (v > valor) { valor = v; mejor = a; } }
    return mejor;
  };
  return { dePie: buscar(false), tumbado: buscar(true), letra, gris: enteras.map((l) => l.gris).sort((a, b) => a - b)[enteras.length >> 1] };
}
