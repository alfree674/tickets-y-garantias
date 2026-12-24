import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { cargarDemo } from '../datos/demo';
import type { Compra, Producto } from '../datos/modelo';
import { escribirPrecio, normalizar } from '../datos/texto';
import { valorTotal } from '../datos/valor';
import { situacion, type Estado, type Situacion } from '../reglas/plazos';
import { estadoIncidencia } from '../reglas/reclamar';
import { AvisoLey } from './AvisoLey';
import { useApp } from './contexto';
import { EstadoDrive } from './EstadoDrive';
import { cuantos, etiqueta, Foto, Mas } from './piezas';

type Filtro = 'todo' | Exclude<Estado, 'sin'>;
const FILTROS: [Filtro, string][] = [
  ['todo', 'Todo'],
  ['pronto', 'Vence pronto'],
  ['plazo', 'En plazo'],
  ['reparacion', 'En reparación'],
  ['vencida', 'Vencida'],
  ['devuelto', 'Devuelto'],
  ['vendido', 'Vendido'],
];

// Se conserva al entrar en una ficha y volver.
const memoria = { filtro: 'todo' as Filtro, texto: '', tienda: '', categoria: '', y: 0 };

const ORDEN: Record<Estado, number> = { pronto: 0, plazo: 1, reparacion: 1, sin: 2, vencida: 3, devuelto: 4, vendido: 4 };

interface Fila { c: Compra; p: Producto; s: Situacion }

export function ordenar(a: Fila, b: Fila): number {
  const lejos = '9999';
  return ORDEN[a.s.estado] - ORDEN[b.s.estado] || (a.s.proximo?.fecha ?? lejos).localeCompare(b.s.proximo?.fecha ?? lejos) || b.c.fecha.localeCompare(a.c.fecha);
}

export function Inicio() {
  const { almacen, estado, compras, hoy, recargar, avisar } = useApp();
  const [f, setF] = useState({ ...memoria });
  const [cargando, setCargando] = useState(false);
  const cambiar = (x: Partial<typeof memoria>) => setF((v) => Object.assign(memoria, { ...v, ...x }) && { ...v, ...x });

  useLayoutEffect(() => {
    scrollTo(0, memoria.y);
    const g = () => { memoria.y = scrollY; };
    addEventListener('scroll', g, { passive: true });
    return () => removeEventListener('scroll', g);
  }, []);
  useEffect(() => { document.title = 'Archivo'; }, []);

  const filas = useMemo(() => compras.flatMap((c) => c.productos.map((p): Fila => ({ c, p, s: situacion(c, p, hoy) }))).sort(ordenar), [compras, hoy]);
  const tiendas = useMemo(() => [...new Set(compras.map((c) => c.tienda))].sort((a, b) => a.localeCompare(b, 'es')), [compras]);
  const categorias = useMemo(() => [...new Set(filas.map((x) => x.p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [filas]);
  const vistas = filas.filter(
    ({ c, p, s }) =>
      (f.filtro === 'todo' || s.estado === f.filtro || (f.filtro === 'plazo' && s.estado === 'pronto')) &&
      (!f.tienda || c.tienda === f.tienda) &&
      (!f.categoria || p.categoria === f.categoria) &&
      normalizar([p.nombre, c.tienda, p.categoria, p.serie, p.notas].join(' ')).includes(normalizar(f.texto.trim())),
  );
  const reclamaciones = filas
    .flatMap(({ c, p }) => p.incidencias.filter((i) => !i.cerrada).map((i) => ({ c, p, i, e: estadoIncidencia(c, p, i, hoy) })))
    .sort((a, b) => Number(b.e.aviso) - Number(a.e.aviso));
  const filtrando = f.filtro !== 'todo' || f.texto || f.tienda || f.categoria;

  return (
    <main class="inicio">
      <h1 class="rotulo"><span>Archivo</span></h1>
      <div class="cuenta">
        <span>{filtrando ? `${vistas.length} de ${cuantos(filas.length, 'producto', 'productos')}` : cuantos(filas.length, 'producto', 'productos')}</span>
        {filas.length > 0 && <a class="valor-total" href="#/valor">{escribirPrecio(valorTotal(compras).centimos)}</a>}
        <a href="#/ajustes">Ajustes</a>
      </div>

      <EstadoDrive />
      <AvisoLey enInicio />
      {reclamaciones.length > 0 && (
        <ul class="abiertas" aria-label="Reclamaciones abiertas">
          {reclamaciones.map(({ c, p, i, e }) => (
            <li key={i.id}><a href={`#/fallo/${c.id}/${p.id}/${i.id}`}><b>{p.nombre}</b><span class={e.aviso ? 'marca' : ''}>{e.texto}</span></a></li>
          ))}
        </ul>
      )}

      {filas.length === 0 ? (
        <section class="vacio">
          <p>Haz una foto al ticket, pon qué has comprado y aquí verás hasta cuándo puedes devolverlo o reclamar.</p>
          {!estado.configurado && <p class="gris">Versión de prueba: todavía no guarda copia en Google Drive. Usa solo datos inventados.</p>}
          <a class="boton lleno-azul" href="#/nueva"><Mas />Añadir una compra</a>
          <button
            type="button"
            class="boton"
            disabled={cargando}
            onClick={async () => {
              setCargando(true);
              try {
                await cargarDemo(almacen, hoy);
              } catch {
                avisar('No se han podido cargar los datos de prueba.');
              }
              await recargar();
              setCargando(false);
            }}
          >
            {cargando ? 'Cargando' : 'Ver con datos de prueba'}
          </button>
        </section>
      ) : (
        <>
          <div class="filtros">
            <input type="search" aria-label="Buscar en el archivo" placeholder="Buscar" value={f.texto} onInput={(e) => cambiar({ texto: e.currentTarget.value })} />
            <select aria-label="Tienda" value={f.tienda} onChange={(e) => cambiar({ tienda: e.currentTarget.value })}>
              <option value="">Tienda</option>
              {tiendas.map((t) => <option key={t}>{t}</option>)}
            </select>
            <select aria-label="Categoría" value={f.categoria} onChange={(e) => cambiar({ categoria: e.currentTarget.value })}>
              <option value="">Categoría</option>
              {categorias.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div class="chips" role="group" aria-label="Estado">
            {FILTROS.map(([k, t]) => (
              <button type="button" key={k} aria-pressed={f.filtro === k} onClick={() => cambiar({ filtro: k })}>{t}</button>
            ))}
          </div>
          <ul class="rejilla">
            {vistas.map(({ c, p, s }) => {
              const [fuerte, resto] = etiqueta(s, p, c, hoy);
              return (
                <li key={p.id}>
                  <a class={`pieza ${s.estado}`} href={`#/producto/${c.id}/${p.id}`}>
                    <Foto producto={p} />
                    <span class="nombre">{p.nombre}</span>
                    <span class={`plazo ${s.estado}`}><b>{fuerte}</b> {resto}</span>
                  </a>
                </li>
              );
            })}
          </ul>
          {vistas.length === 0 && (
            <p class="nada">Nada con esos filtros. <button type="button" class="enlace" onClick={() => cambiar({ filtro: 'todo', texto: '', tienda: '', categoria: '' })}>Ver todo</button></p>
          )}
          <a class="boton lleno-azul anadir" href="#/nueva"><Mas />Añadir</a>
        </>
      )}
    </main>
  );
}
