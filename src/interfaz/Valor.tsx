import { useEffect } from 'preact/hooks';
import { escribirPrecio } from '../datos/texto';
import { valorTotal } from '../datos/valor';
import { useApp, volver } from './contexto';
import { cuantos, Flecha } from './piezas';

export function ValorTotal() {
  const { compras } = useApp();
  const v = valorTotal(compras);
  useEffect(() => { document.title = 'Valor total, Archivo'; }, []);
  return (
    <main class="valor">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver()}><Flecha /></button>
        <h1>Lo que tienes</h1>
      </header>
      <p class="total">{escribirPrecio(v.centimos)}</p>
      <p class="sub gris">Lo que pagaste por {cuantos(v.productos, 'producto', 'productos')}, no lo que valen ahora. No cuenta lo devuelto ni lo vendido.{v.sinPrecio > 0 && ` ${v.sinPrecio === 1 ? 'Hay 1 sin precio.' : `Hay ${v.sinPrecio} sin precio.`}`}</p>
      <section>
        <h2>Por categoría</h2>
        <table>
          <thead class="oculto"><tr><th scope="col">Categoría</th><th scope="col">Productos</th><th scope="col">Valor</th></tr></thead>
          <tbody>{v.categorias.map((x) => <tr key={x.nombre}><th scope="row">{x.nombre}</th><td class="gris">{x.productos}</td><td>{escribirPrecio(x.centimos)}</td></tr>)}</tbody>
        </table>
      </section>
      <section>
        <h2>De más a menos</h2>
        <table>
          <thead class="oculto"><tr><th scope="col">Producto</th><th scope="col">Valor</th></tr></thead>
          <tbody>{v.lista.map(({ c, p, centimos }) => <tr key={p.id}><th scope="row"><a href={`#/producto/${c.id}/${p.id}`}>{p.nombre}</a></th><td>{escribirPrecio(centimos)}</td></tr>)}</tbody>
        </table>
      </section>
    </main>
  );
}
