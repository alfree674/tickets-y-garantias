import type { Compra, Producto } from './modelo';

export interface Valor {
  centimos: number;
  /** Cuántos productos tienes, con precio o sin él. */
  productos: number;
  sinPrecio: number;
  categorias: { nombre: string; centimos: number; productos: number }[];
  /** De más a menos caro. */
  lista: { c: Compra; p: Producto; centimos: number }[];
}

/** Lo que se pagó por lo que sigues teniendo. No cuenta lo devuelto ni lo vendido. */
export function valorTotal(compras: Compra[]): Valor {
  const mios = compras.flatMap((c) => c.productos.filter((p) => !p.salida).map((p) => ({ c, p })));
  const lista = mios.flatMap(({ c, p }) => (p.centimos === null ? [] : [{ c, p, centimos: p.centimos }])).sort((a, b) => b.centimos - a.centimos);
  const categorias = new Map<string, Valor['categorias'][number]>();
  for (const { p } of mios) {
    const nombre = p.categoria || 'Sin categoría';
    const x = categorias.get(nombre) ?? { nombre, centimos: 0, productos: 0 };
    categorias.set(nombre, { nombre, centimos: x.centimos + (p.centimos ?? 0), productos: x.productos + 1 });
  }
  return {
    centimos: lista.reduce((t, x) => t + x.centimos, 0),
    productos: mios.length,
    sinPrecio: mios.length - lista.length,
    categorias: [...categorias.values()].sort((a, b) => b.centimos - a.centimos),
    lista,
  };
}
