import { useState } from 'preact/hooks';
import { reparacionVacia, type Compra, type Producto, type Reparacion } from '../datos/modelo';
import { pareceTarjeta } from '../datos/texto';
import { esFecha, textoFecha } from '../reglas/fechas';
import { estadoIncidencia } from '../reglas/reclamar';
import { useApp } from './contexto';
import { Campo, Dialogo, Opciones } from './piezas';

/** Fallos y reparaciones de un producto, de lo más nuevo a lo más antiguo. */
export function Historial({ compra: c, producto: p, aplicar }: { compra: Compra; producto: Producto; aplicar(f: (p: Producto) => void): Promise<unknown> }) {
  const { hoy } = useApp();
  // Posición en la lista, o -1 para una nueva.
  const [abierta, setAbierta] = useState<number | null>(null);
  const filas = [
    ...p.incidencias.map((i) => {
      const e = estadoIncidencia(c, p, i, hoy);
      return {
        fecha: i.visto,
        vista: (
          <a href={`#/fallo/${c.id}/${p.id}/${i.id}`}>
            <b>{i.problema || 'Devolución'}</b>
            <span class={e.aviso ? 'marca' : 'gris'}>{e.texto}</span>
          </a>
        ),
      };
    }),
    ...p.reparaciones.map((r, n) => ({
      fecha: r.desde,
      vista: (
        <button type="button" onClick={() => setAbierta(n)}>
          <b>{r.hasta ? `Reparación, de vuelta el ${textoFecha(r.hasta)}` : 'En reparación'}</b>
          <span class="gris">{r.enGarantia ? 'En garantía' : 'Sin garantía'}{r.notas && `. ${r.notas}`}</span>
        </button>
      ),
    })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return (
    <section class="historial">
      <h2>Fallos y reparaciones</h2>
      {filas.length > 0 && <ul>{filas.map((f, n) => <li key={n}><span class="gris">{textoFecha(f.fecha)}</span>{f.vista}</li>)}</ul>}
      <button type="button" class="enlace" onClick={() => setAbierta(-1)}>Apuntar una reparación</button>
      {abierta !== null && <EditarReparacion c={c} p={p} n={abierta} cerrar={() => setAbierta(null)} aplicar={aplicar} />}
    </section>
  );
}

function EditarReparacion({ c, p, n, cerrar, aplicar }: { c: Compra; p: Producto; n: number; cerrar(): void; aplicar(f: (p: Producto) => void): Promise<unknown> }) {
  const { hoy } = useApp();
  const [r, setR] = useState<Reparacion>(() => p.reparaciones[n] ?? reparacionVacia(hoy));
  const otraAbierta = p.reparaciones.some((x, k) => k !== n && !x.hasta);
  const desde = !esFecha(r.desde) || r.desde < c.fecha || r.desde > hoy ? `Elige un día entre el ${textoFecha(c.fecha)} y hoy.` : '';
  const hasta = r.hasta === null
    ? otraAbierta ? 'Ya hay otra reparación sin acabar. Pon cuándo te devolvieron esta.' : ''
    : !esFecha(r.hasta) || r.hasta < r.desde || r.hasta > hoy ? 'Tiene que estar entre el día en que lo llevaste y hoy.' : '';
  const notas = pareceTarjeta(r.notas) ? 'Parece un número de tarjeta. Quítalo: la app no debe guardarlo.' : '';
  const hacer = async (f: (p: Producto) => void) => { if (await aplicar(f)) cerrar(); };
  return (
    <Dialogo titulo="Reparación" cerrar={cerrar}>
      <Campo titulo="Lo llevé el" error={desde}><input type="date" min={c.fecha} max={hoy} value={r.desde} onInput={(e) => setR({ ...r, desde: e.currentTarget.value })} /></Campo>
      <Campo titulo="Me lo devolvieron el" error={hasta} ayuda="Vacío si sigue allí."><input type="date" min={r.desde} max={hoy} value={r.hasta ?? ''} onInput={(e) => setR({ ...r, hasta: e.currentTarget.value || null })} /></Campo>
      <Opciones titulo="Quién la paga" nombre="garantia" valor={r.enGarantia ? 'si' : 'no'} opciones={[['si', 'Garantía'], ['no', 'Yo']]} alCambiar={(v) => setR({ ...r, enGarantia: v === 'si' })} />
      <p class="gris">Solo las que hace la garantía sin cobrarte alargan el plazo legal.</p>
      <Campo titulo="Notas" error={notas}><textarea rows={2} value={r.notas} placeholder="Taller, qué hicieron, precio" onInput={(e) => setR({ ...r, notas: e.currentTarget.value })} /></Campo>
      <button type="button" class="boton lleno-azul" disabled={!!(desde || hasta || notas)} onClick={() => hacer((x) => { if (n < 0) x.reparaciones.push(r); else x.reparaciones[n] = r; })}>Guardar</button>
      {n >= 0 && <button type="button" class="boton" onClick={() => hacer((x) => { x.reparaciones.splice(n, 1); })}>Borrar esta reparación</button>}
      <button type="button" class="enlace" onClick={cerrar}>Cancelar</button>
    </Dialogo>
  );
}
