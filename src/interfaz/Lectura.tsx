import { useEffect, useRef, useState } from 'preact/hooks';
import { SesionCaducada, SinConexion } from '../datos/drive/api';
import type { Archivo, Compra } from '../datos/modelo';
import { escribirPrecio } from '../datos/texto';
import { aplicar, eleccionInicial, type Eleccion } from '../lectura/aplicar';
import type { Leido as LoLeido } from '../lectura/corregir';
import { SinLector } from '../lectura/archivos';
import type { Lectura as Leido } from '../lectura/interpretar';
import type { Paso } from '../lectura/leer';
import { textoFecha } from '../reglas/fechas';
import { useApp } from './contexto';
import { cuantos, Dialogo } from './piezas';

/** Botón que lee el ticket y enseña lo que ha entendido. No cambia la compra hasta que se aceptan los datos. */
export function Leer(p: { ids: string[]; nuevos: Map<string, Archivo>; compra: Compra; fechaTocada: boolean; usar(c: Compra, leido: LoLeido): void }) {
  const { almacen, compras, hoy } = useApp();
  const [paso, setPaso] = useState<Paso | null>(null);
  const [fallo, setFallo] = useState('');
  const [leido, setLeido] = useState<{ lectura: Leido; texto: string } | null>(null);
  const corte = useRef<AbortController | null>(null);
  useEffect(() => () => corte.current?.abort(), []);
  // Al cambiar las fotos, lo que se estuviera leyendo ya no vale.
  const clave = p.ids.join();
  useEffect(() => () => { corte.current?.abort(); setPaso(null); setFallo(''); }, [clave]);

  const empezar = async () => {
    const c = (corte.current = new AbortController());
    setFallo('');
    setPaso({ que: 'leer', parte: 0, pagina: 1, total: p.ids.length });
    try {
      const archivos: Archivo[] = [];
      for (const id of p.ids) {
        const a = p.nuevos.get(id) ?? (await almacen.archivo(id));
        if (a) archivos.push(a);
      }
      c.signal.throwIfAborted();
      if (!archivos.length) throw new Error('Sin archivos');
      const { leerTicket } = await import('../lectura/leer');
      const tiendas = [...new Set(compras.filter((x) => x.vendedor === 'profesional').map((x) => x.tienda))];
      const r = await leerTicket(archivos, { hoy, tiendas, aprendido: await almacen.aprendido(), corte: c.signal, alAvanzar: setPaso });
      if (c.signal.aborted) return;
      const { tienda, fecha, productos } = r.lectura;
      if (!tienda && !fecha && !productos.length && !r.lectura.tarjeta) setFallo('No se entiende. Prueba con más luz, el papel estirado y la foto de cerca, o escribe los datos a mano.');
      else setLeido(r);
    } catch (e) {
      if (c.signal.aborted) return;
      setFallo(
        e instanceof SinLector ? e.message
        : e instanceof SinConexion ? 'El ticket está en Google Drive. Necesitas conexión para leerlo.'
        : e instanceof SesionCaducada ? 'El ticket está en Google Drive. Entra en tu cuenta desde Ajustes para leerlo.'
        : 'No se ha podido leer. Puedes escribir los datos a mano.',
      );
    }
    setPaso(null);
  };

  return (
    <div class="leer">
      {paso ? (
        <>
          <p>{paso.que === 'bajar' ? 'Descargando el lector, hasta 6 MB. Solo la primera vez.' : paso.total > 1 ? `Leyendo ${paso.pagina} de ${paso.total}` : 'Leyendo el ticket'}</p>
          <progress aria-label="Avance" max={1} value={paso.parte} />
          <button type="button" class="enlace" onClick={() => { corte.current?.abort(); setPaso(null); }}>Cancelar</button>
        </>
      ) : (
        <button type="button" class="boton" onClick={empezar}>Leer los datos del ticket</button>
      )}
      <div role="alert">{fallo && <p class="discrepancia">{fallo}</p>}</div>
      {leido && <Revisar {...leido} compra={p.compra} fechaTocada={p.fechaTocada} cerrar={() => setLeido(null)} usar={(c, x) => { p.usar(c, x); setLeido(null); }} />}
    </div>
  );
}

function Revisar({ lectura: l, texto, compra: c, fechaTocada, usar, cerrar }: { lectura: Leido; texto: string; compra: Compra; fechaTocada: boolean; usar(c: Compra, leido: LoLeido): void; cerrar(): void }) {
  const [e, setE] = useState<Eleccion>(() => eleccionInicial(l, c, fechaTocada));
  const marcados = e.productos.filter(Boolean).length;
  const dudosos = l.productos.filter((p) => p.dudas.length).length;
  const algo = marcados > 0 || e.tienda || e.fecha || e.online || e.devolucion;
  const poner = (x: Partial<Eleccion>) => setE((v) => ({ ...v, ...x }));
  return (
    <Dialogo titulo="Esto se ha leído" cerrar={cerrar}>
      <p>Marca lo que quieras usar. Después puedes corregirlo.</p>
      {l.tarjeta && <p class="discrepancia">En la foto se ve un número de tarjeta entero. Quita la foto, tapa el número en el papel y hazla otra vez.</p>}
      <div class="leido">
        {l.tienda && <Dato marcado={e.tienda} alMarcar={(tienda) => poner({ tienda })} que="Tienda" valor={e.tiendaSinCorregir ? l.tienda.crudo! : l.tienda.valor} dudoso={l.tienda.dudoso} crudo={l.tienda.crudo} sinCorregir={e.tiendaSinCorregir} alCorregir={(v) => poner({ tiendaSinCorregir: v })} ahora={c.tienda !== l.tienda.valor ? c.tienda : ''} />}
        {l.fecha && <Dato marcado={e.fecha} alMarcar={(fecha) => poner({ fecha })} que="Fecha" valor={textoFecha(l.fecha.valor)} dudoso={l.fecha.dudoso} ahora={fechaTocada && c.fecha !== l.fecha.valor && c.fecha ? textoFecha(c.fecha) : ''} />}
        {l.online && c.canal !== 'online' && c.vendedor === 'profesional' && <Dato marcado={e.online} alMarcar={(online) => poner({ online })} que="Compra" valor="Online" nota="Habla de un pedido o un envío. Márcalo solo si no fuiste a la tienda, porque cambia el plazo." />}
        {l.devolucion && <Dato marcado={e.devolucion} alMarcar={(devolucion) => poner({ devolucion })} que="Devolución" valor={`${l.devolucion.dias} días`} nota={`Pone: «${l.devolucion.texto}»`} />}
      </div>
      {l.avisos.map((t) => <p class="discrepancia" key={t}>{t}</p>)}
      {l.productos.length > 0 ? (
        <fieldset class="leido">
          <legend>Productos</legend>
          {dudosos > 0 && <p>{cuantos(dudosos, 'nombre dudoso', 'nombres dudosos')}, en naranja. Las palabras de los demás se reconocen.</p>}
          {l.productos.length > 6 && <p>Hay {l.productos.length}. Marca los que quieras guardar.</p>}
          {l.productos.map((p, i) => (
            <Dato key={i} marcado={e.productos[i]} alMarcar={(v) => poner({ productos: e.productos.map((x, j) => (j === i ? v : x)) })} valor={(e.sinCorregir[i] ? p.crudo! : p.nombre) || 'Sin nombre'} dudas={p.dudas} crudo={p.crudo} sinCorregir={e.sinCorregir[i]} alCorregir={(v) => poner({ sinCorregir: e.sinCorregir.map((x, j) => (j === i ? v : x)) })} precio={p.centimos === null ? '' : escribirPrecio(p.centimos)} dudoso={p.dudoso} nota={p.serie && `Número de serie ${p.serie}`} />
          ))}
        </fieldset>
      ) : <p>No se ha encontrado ningún producto. Escríbelo a mano.</p>}
      <details>
        <summary>Ver todo el texto</summary>
        <pre>{texto}</pre>
      </details>
      <button type="button" class="boton lleno-azul" disabled={!algo} onClick={() => { const r = aplicar(l, e, c); usar(r.compra, r.leido); }}>{marcados ? `Usar con ${cuantos(marcados, 'producto', 'productos')}` : 'Usar estos datos'}</button>
      <button type="button" class="enlace" onClick={cerrar}>No usar nada</button>
    </Dialogo>
  );
}

function Dato(p: { marcado: boolean; alMarcar(v: boolean): void; que?: string; valor: string; precio?: string; dudoso?: boolean; dudas?: string[]; crudo?: string; sinCorregir?: boolean; alCorregir?(v: boolean): void; nota?: string; ahora?: string }) {
  return (
    <div class="dato">
      <label>
        <input type="checkbox" checked={p.marcado} onChange={(e) => p.alMarcar(e.currentTarget.checked)} />
        <span>
          {p.que && <span class="gris">{p.que} </span>}
          <b><Dudoso texto={p.valor} dudas={p.dudas ?? []} /></b>
          {p.dudoso && <em>Compruébalo</em>}
          {p.ahora && <span class="gris nota">Ahora pone {p.ahora}</span>}
          {p.nota && <span class="gris nota">{p.nota}</span>}
          {p.crudo && !p.sinCorregir && <span class="gris nota">Corregido. En el ticket se lee «{p.crudo}»</span>}
        </span>
        {p.precio && <span class="precio">{p.precio}</span>}
      </label>
      {p.crudo && <button type="button" class="enlace" onClick={() => p.alCorregir!(!p.sinCorregir)}>{p.sinCorregir ? 'Volver a corregirlo' : 'Dejarlo como se lee'}</button>}
    </div>
  );
}

/** El nombre, con las palabras que no están claras subrayadas. */
function Dudoso({ texto, dudas }: { texto: string; dudas: string[] }) {
  if (!dudas.length) return <>{texto}</>;
  return <>{texto.split(/(\s+)/).map((t) => (dudas.some((d) => t.toLowerCase().includes(d.toLowerCase())) ? <mark>{t}</mark> : t))}</>;
}
