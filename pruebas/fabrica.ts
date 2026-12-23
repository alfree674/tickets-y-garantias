import { compraVacia, productoVacio, type Compra, type Producto } from '../src/datos/modelo';

export const producto = (x: Partial<Producto> = {}): Producto => ({ ...productoVacio(), nombre: 'Cosa', ...x });

export function compra(x: Partial<Compra> = {}, ...productos: Partial<Producto>[]): Compra {
  const base = compraVacia('2026-12-15');
  return { ...base, tienda: 'Tienda', productos: (productos.length ? productos : [{}]).map(producto), ...x };
}
