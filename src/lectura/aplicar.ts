/** Pasa a una compra lo que se ha elegido de la lectura. No toca nada que no se haya marcado. */
import { nuevoId, productoVacio, type Compra, type Producto } from '../datos/modelo';
import { normalizar } from '../datos/texto';
import type { Leido } from './corregir';
import type { Lectura } from './interpretar';

export interface Eleccion {
  tienda: boolean;
  fecha: boolean;
  online: boolean;
  devolucion: boolean;
  productos: boolean[];
  /** Nombres que se quedan como se leyeron, sin la corrección de la app. */
  sinCorregir: boolean[];
  tiendaSinCorregir: boolean;
}

const sinRellenar = (p: Producto) => !p.nombre.trim() && p.centimos === null;

/** Lo que sale marcado al principio. Lo que ya estaba escrito no se cambia si no lo pide el usuario. */
export function eleccionInicial(l: Lectura, c: Compra, fechaTocada: boolean): Eleccion {
  const yaEsta = (nombre: string, centimos: number | null) =>
    c.productos.some((p) => !sinRellenar(p) && ((!!nombre && normalizar(p.nombre.trim()) === normalizar(nombre)) || (p.centimos !== null && p.centimos === centimos)));
  // En la compra del súper no se suele querer guardar todo: ahí se elige uno a uno.
  const pocos = l.productos.length <= 6;
  return {
    tienda: !!l.tienda && !c.tienda.trim(),
    fecha: !!l.fecha && !fechaTocada,
    // Cambian los plazos: solo si lo confirma el usuario.
    online: false,
    devolucion: false,
    productos: l.productos.map((p) => pocos && !/^bolsa/i.test(p.nombre) && !yaEsta(p.nombre, p.centimos)),
    sinCorregir: l.productos.map(() => false),
    tiendaSinCorregir: false,
  };
}

/** Devuelve también lo que se leyó, para aprender de lo que se cambie después. */
export function aplicar(l: Lectura, e: Eleccion, c: Compra): { compra: Compra; leido: Leido } {
  const leido: Leido = { tienda: null, productos: {} };
  const x = structuredClone(c);
  if (l.tienda) {
    leido.tienda = { cruda: l.tienda.crudo ?? l.tienda.valor, puesta: l.tienda.valor };
    if (e.tienda) x.tienda = e.tiendaSinCorregir ? l.tienda.crudo! : l.tienda.valor;
  }
  if (e.fecha && l.fecha) x.fecha = l.fecha.valor;
  if (e.online) x.canal = 'online';
  if (e.devolucion && l.devolucion) {
    x.condiciones.devolucion = { tipo: 'dias', dias: l.devolucion.dias, desde: 'compra' };
    if (!x.condiciones.texto.includes(l.devolucion.texto)) x.condiciones.texto = [x.condiciones.texto.trim(), l.devolucion.texto].filter(Boolean).join('\n');
    // Lo dice el ticket, así que es de ese día.
    x.condiciones.consultadas ??= x.fecha;
  }
  l.productos.forEach((p, i) => {
    if (!e.productos[i]) return;
    let destino = x.productos.find(sinRellenar);
    if (!destino) {
      destino = { ...productoVacio(), id: nuevoId(), estado: x.vendedor === 'particular' ? 'segunda' : 'nuevo' };
      x.productos.push(destino);
    }
    // Un hueco vacío se rellena sin perder la foto o los papeles que ya tuviera.
    destino.nombre = e.sinCorregir[i] ? p.crudo! : p.nombre;
    // Si se deshace la corrección, se compara con ella al guardar y así no vuelve a salir.
    leido.productos[destino.id] = { crudo: p.crudo ?? p.nombre, puesto: p.nombre, dudas: p.dudas };
    destino.centimos = p.centimos;
    destino.serie ||= p.serie;
  });
  return { compra: x, leido };
}
