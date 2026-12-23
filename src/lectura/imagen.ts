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
      // Hay tinta si una parte pequeña del cuadrito es mucho más oscura que el resto.
      let oscuros = 0;
      for (let q = 0; q < Math.min(k * 0.62, k - 10); q++) oscuros += cubos[q];
      if (oscuros > n * 0.02 && oscuros < n * 0.5) tinta[by * w + bx] = 1;
    }

  const papel = buscarPapel(luz, tinta, w, h);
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
  return { datos, ancho, alto };
}

/**
 * Qué cuadritos son papel: la zona con más letra, sin cruzar bordes bruscos.
 * Una sombra cambia la luz poco a poco; el borde del papel, de golpe.
 * Si no se distingue de la mesa, se toma toda la foto.
 */
function buscarPapel(luz: Uint8ClampedArray, tinta: Uint8Array, w: number, h: number): Uint8Array {
  const { umbral, distancia, claros } = otsu(luz);
  let zona: ReturnType<typeof zonaConLetra> = null;
  // Se empieza permitiendo sombras fuertes. Si así se cuela la mesa, se exige más.
  for (const minimo of [0.84, 0.88, 0.92]) {
    zona = zonaConLetra(luz, tinta, w, h, (a, b) => Math.min(luz[a], luz[b]) > Math.max(luz[a], luz[b]) * minimo);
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

function suavizar(luz: Uint8ClampedArray, papel: Uint8Array, w: number, h: number): Float32Array {
  // Un cuadrito mucho más oscuro que sus vecinos es tinta (un logotipo), no sombra: se sube con el máximo cercano.
  const alta = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const a = x + dx, b = y + dy;
          if (a >= 0 && b >= 0 && a < w && b < h && papel[b * w + a]) m = Math.max(m, luz[b * w + a]);
        }
      alta[y * w + x] = m;
    }
  const salida = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const a = x + dx, b = y + dy;
          if (a >= 0 && b >= 0 && a < w && b < h && alta[b * w + a]) { s += alta[b * w + a]; n++; }
        }
      salida[y * w + x] = n ? s / n : 255;
    }
  return salida;
}

/**
 * Cuántos grados está torcido el texto (entre -15 y 15), con el papel de pie y tumbado.
 * Con el texto recto, los renglones y los huecos entre ellos quedan muy marcados.
 */
export function inclinacion(g: Gris): { dePie: number; tumbado: number } {
  const paso = Math.max(1, Math.floor(Math.max(g.ancho, g.alto) / 900));
  const puntos: number[] = [];
  for (let y = 0; y < g.alto - paso; y += paso)
    for (let x = 0; x < g.ancho - paso; x += paso) {
      let m = 255;
      for (let dy = 0; dy < paso; dy++) for (let dx = 0; dx < paso; dx++) m = Math.min(m, g.datos[(y + dy) * g.ancho + x + dx]);
      if (m < 128) puntos.push(x / paso, y / paso);
    }
  if (puntos.length < 400) return { dePie: 0, tumbado: 0 };
  // Con unos cuantos miles de puntos basta.
  const salto = Math.max(2, 2 * Math.floor(puntos.length / 2 / 40_000));
  const lado = Math.ceil((g.ancho + g.alto) / paso) + 2;
  const nota = (grados: number, deLado: boolean) => {
    const r = (grados * Math.PI) / 180;
    const s = Math.sin(r), c = Math.cos(r);
    const filas = new Float32Array(lado * 2);
    for (let i = 0; i < puntos.length; i += salto) {
      const x = deLado ? puntos[i + 1] : puntos[i];
      const y = deLado ? -puntos[i] : puntos[i + 1];
      filas[Math.round(y * c - x * s) + lado]++;
    }
    let t = 0;
    for (let i = 1; i < filas.length; i++) t += (filas[i] - filas[i - 1]) ** 2;
    return t;
  };
  const buscar = (deLado: boolean) => {
    let mejor = 0, valor = nota(0, deLado) * 1.02;
    for (let a = -15; a <= 15; a++) { const v = nota(a, deLado); if (v > valor) { valor = v; mejor = a; } }
    for (const d of [0.5, 0.25]) for (const a of [mejor - d, mejor + d]) { const v = nota(a, deLado); if (v > valor) { valor = v; mejor = a; } }
    return mejor;
  };
  return { dePie: buscar(false), tumbado: buscar(true) };
}
