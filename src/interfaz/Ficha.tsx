import { useEffect, useState } from 'preact/hooks';
import { archivosDe, DOCS, reparacionVacia, type Archivo, type Compra, type Producto, type TipoDoc } from '../datos/modelo';
import { escribirPrecio } from '../datos/texto';
import { esFecha, textoFecha, type Fecha } from '../reglas/fechas';
import { enPausa, REGLAS, situacion, type Origen, type Plazo } from '../reglas/plazos';
import { AlCalendario } from './Calendario';
import { useApp, volver } from './contexto';
import { Historial } from './Historial';
import { cuantos, Dialogo, Elegir, etiqueta, Flecha, Foto, Hoja, Mas } from './piezas';

const ORIGEN: Record<Origen, string> = { legal: 'Ley', tienda: 'Tienda', comercial: 'Garantía comercial', corregida: 'Corregida' };

function FilaPlazo(p: { titulo: string; plazo: Plazo; hoy: Fecha; pausa?: boolean; corregir(f: Fecha | null): void }) {
  const { plazo, hoy } = p;
  const [fecha, setFecha] = useState(plazo.fecha ?? '');
  const vencido = plazo.fecha !== null && plazo.fecha < hoy;
  const corregida = plazo.aplicada?.origen === 'corregida';
  return (
    <div class="fila">
      <div class="que">{p.titulo}</div>
      <div>
        <div class={`fecha ${vencido ? 'pasada' : ''}`}>{plazo.fecha ? `${vencido ? 'Acabó el ' : ''}${textoFecha(plazo.fecha)}` : 'Sin fecha'}</div>
        <div class="gris">{p.pausa && plazo.aplicada?.origen === 'legal' ? 'En pausa mientras está en reparación' : (plazo.aplicada?.detalle ?? plazo.notas[0])}</div>
        {plazo.discrepancias.map((d) => <p class="discrepancia" key={d}>{d}</p>)}
        <details>
          <summary>De dónde sale</summary>
          <dl>
            {plazo.opciones.map((o) => {
              const regla = REGLAS.find((r) => r.id === o.reglaId);
              return (
                <div key={o.origen} class={o === plazo.aplicada ? 'elegida' : ''}>
                  <dt>{ORIGEN[o.origen]}: {textoFecha(o.fecha)}{o === plazo.aplicada && plazo.opciones.length > 1 ? ' (se aplica)' : ''}</dt>
                  <dd>
                    {o.detalle}.{' '}
                    {regla && <a href={regla.fuente} target="_blank" rel="noreferrer">{regla.norma}</a>}
                  </dd>
                </div>
              );
            })}
          </dl>
          {plazo.notas.map((n) => <p key={n}>{n}</p>)}
          <p>Es una fecha orientativa. Si sabes que es otra, corrígela.</p>
          <div class="corregir">
            <input type="date" aria-label={`Corregir fecha de ${p.titulo.toLowerCase()}`} value={fecha} onInput={(e) => setFecha(e.currentTarget.value)} />
            <button type="button" class="boton" disabled={!esFecha(fecha) || fecha === plazo.fecha} onClick={() => p.corregir(fecha)}>Corregir</button>
            {corregida && <button type="button" class="boton" onClick={() => p.corregir(null)}>Volver a la calculada</button>}
          </div>
        </details>
      </div>
    </div>
  );
}

export function Ficha({ compra: c, producto: p }: { compra: Compra; producto: Producto }) {
  const { hoy, guardar } = useApp();
  const [cambiando, setCambiando] = useState(false);
  const s = situacion(c, p, hoy);
  const [fuerte, resto] = etiqueta(s, p, c, hoy);
  useEffect(() => { document.title = `${p.nombre}, Archivo`; }, [p.nombre]);

  const cambiar = (f: (p: Producto, c: Compra) => void, nuevos?: Archivo[]) => {
    const copia = structuredClone(c);
    f(copia.productos.find((x) => x.id === p.id)!, copia);
    return guardar(copia, nuevos);
  };
  const meter = (tipo: TipoDoc) => async (a: Archivo[]) => {
    await cambiar((x, y) => { archivosDe(y, x, tipo).push(...a.map((z) => z.id)); }, a);
  };
  const pendiente = p.incidencias.find((i) => !i.cerrada);
  const otros = c.productos.filter((x) => x.id !== p.id);
  const datos: [string, string][] = [
    ['Categoría', p.categoria],
    ['Número de serie', p.serie],
    ['Notas', p.notas],
    ['Condiciones de la tienda', c.condiciones.texto && `${c.condiciones.texto}${c.condiciones.consultadas ? ` (copiadas el ${textoFecha(c.condiciones.consultadas)})` : ''}`],
  ];

  return (
    <main class="ficha">
      <div class="imagen">
        <Foto producto={p} alt={p.nombre} entera />
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver()}><Flecha /></button>
        <div class={`plazo ${s.estado}`}><b>{fuerte}</b> {resto}</div>
      </div>
      <div class="info">
        <h1>{p.nombre}</h1>
        <p class="donde">
          {[c.tienda, p.centimos !== null && escribirPrecio(p.centimos)].filter(Boolean).join(', ')}<br />
          <span class="gris">{textoFecha(c.fecha)}, {c.canal === 'online' ? 'online' : 'en persona'}{p.estado === 'segunda' ? ', segunda mano' : ''}{c.vendedor === 'particular' ? ', a un particular' : ''}{c.prueba ? ', dato de prueba' : ''}</span>
        </p>
        <FilaPlazo key={`d${c.rev}`} titulo="Devolución" plazo={s.devolucion} hoy={hoy} corregir={(f) => cambiar((x) => { x.correcciones.devolucion = f; })} />
        <FilaPlazo key={`g${c.rev}`} titulo="Garantía" plazo={s.garantia} hoy={hoy} pausa={enPausa(p)} corregir={(f) => cambiar((x) => { x.correcciones.garantia = f; })} />
        <AlCalendario compra={c} producto={p} />

        <ul class="docs">
          {DOCS.map(({ tipo, nombre }) => {
            const ids = archivosDe(c, p, tipo);
            return (
              <li key={tipo}>
                {ids.length ? (
                  <a href={`#/documento/${c.id}/${p.id}/${tipo}`}>
                    <span class="hueco"><Hoja id={ids[0]} /></span>
                    <span>{nombre}</span>
                    <span class="gris">{cuantos(ids.length, 'archivo', 'archivos')}</span>
                  </a>
                ) : (
                  <Elegir uso="documento" varios etiqueta={`Añadir ${nombre.toLowerCase()}`} alElegir={meter(tipo)}>
                    <span class="hueco falta"><Mas /></span>
                    <span>{nombre}</span>
                    <span class="gris">Escanear</span>
                  </Elegir>
                )}
              </li>
            );
          })}
        </ul>

        <dl class="datos">
          {datos.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          {otros.length > 0 && (
            <div>
              <dt>En el mismo ticket</dt>
              <dd>{otros.map((o) => <a key={o.id} href={`#/producto/${c.id}/${o.id}`}>{o.nombre}</a>)}</dd>
            </div>
          )}
        </dl>
        <Historial compra={c} producto={p} aplicar={cambiar} />
      </div>
      <div class="barra">
        {!p.salida && (pendiente
          ? <a class="boton lleno-azul" href={`#/fallo/${c.id}/${p.id}/${pendiente.id}`}>Reclamación</a>
          : <a class="boton lleno-azul" href={`#/fallo/${c.id}/${p.id}`}>Algo falla</a>)}
        <a class="boton" href={`#/editar/${c.id}`}>Editar</a>
        <button type="button" class="boton" aria-label="Cambiar estado" onClick={() => setCambiando(true)}>Estado</button>
      </div>
      {cambiando && <CambiarEstado compra={c} producto={p} cerrar={() => setCambiando(false)} aplicar={cambiar} />}
    </main>
  );
}

function CambiarEstado(x: { compra: Compra; producto: Producto; cerrar(): void; aplicar(f: (p: Producto) => void): Promise<unknown> }) {
  const { hoy } = useApp();
  const [fecha, setFecha] = useState(hoy);
  const { salida, reparaciones } = x.producto;
  const abierta = reparaciones.find((r) => r.hasta === null);
  const minimo = abierta?.desde ?? x.compra.fecha;
  const vale = esFecha(fecha) && fecha >= minimo && fecha <= hoy;
  const hacer = async (f: (p: Producto) => void) => {
    if (await x.aplicar(f)) x.cerrar();
  };
  return (
    <Dialogo titulo="Cambiar estado" cerrar={x.cerrar}>
      {salida ? (
        <button type="button" class="boton" onClick={() => hacer((p) => { p.salida = null; })}>Sigo teniéndolo</button>
      ) : (
        <>
          <label class="campo">
            <span class="titulo">Desde qué día</span>
            <input type="date" value={fecha} min={minimo} max={hoy} onInput={(e) => setFecha(e.currentTarget.value)} />
            {!vale && <span class="error" role="alert">Elige un día entre el {textoFecha(minimo)} y hoy.</span>}
          </label>
          {abierta ? (
            <button type="button" class="boton" disabled={!vale} onClick={() => hacer((p) => { p.reparaciones.find((r) => r.hasta === null)!.hasta = fecha; })}>Ya está reparado</button>
          ) : (
            <button type="button" class="boton" disabled={!vale} onClick={() => hacer((p) => { p.reparaciones.push({ ...reparacionVacia(fecha), incidencia: p.incidencias.find((i) => !i.cerrada)?.id ?? null }); })}>Está en reparación</button>
          )}
          <button type="button" class="boton" disabled={!vale} onClick={() => hacer((p) => { p.salida = { tipo: 'devuelto', fecha }; })}>Lo he devuelto</button>
          <button type="button" class="boton" disabled={!vale} onClick={() => hacer((p) => { p.salida = { tipo: 'vendido', fecha }; })}>Lo he vendido</button>
        </>
      )}
      <button type="button" class="enlace" onClick={x.cerrar}>Cancelar</button>
    </Dialogo>
  );
}
