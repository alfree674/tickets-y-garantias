import { useState } from 'preact/hooks';
import { ANTELACION, enlaceGoogle, hacerIcs, vencimientos, type Vencimiento } from '../datos/calendario';
import type { Compra, Producto } from '../datos/modelo';
import { textoFecha, type Fecha } from '../reglas/fechas';
import { useApp } from './contexto';
import { cuantos, Dialogo } from './piezas';

/** En el móvil abre el menú de compartir si admite el archivo; si no, lo descarga. */
async function entregar(lista: Vencimiento[], hoy: Fecha, nombre: string) {
  const archivo = new File([hacerIcs(lista, hoy)], nombre, { type: 'text/calendar' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [archivo] })) {
    try {
      return await navigator.share({ files: [archivo] });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(archivo);
  Object.assign(document.createElement('a'), { href: url, download: nombre }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const AVISO = `Avisa ${ANTELACION.devolucion} días antes de acabar la devolución, ${ANTELACION.garantia} antes de acabar la garantía y el último día.`;

/** En la ficha: los plazos de un producto. */
export function AlCalendario({ compra, producto }: { compra: Compra; producto: Producto }) {
  const { hoy } = useApp();
  const [abierto, setAbierto] = useState(false);
  const lista = vencimientos([compra], hoy, producto.id);
  if (!lista.length) return null;
  return (
    <>
      <button type="button" class="enlace" onClick={() => setAbierto(true)}>Añadir al calendario</button>
      {abierto && (
        <Dialogo titulo="Añadir al calendario" cerrar={() => setAbierto(false)}>
          <button type="button" class="boton" onClick={() => entregar(lista, hoy, 'vencimientos.ics')}>Archivo para el calendario</button>
          <p class="gris">{AVISO}</p>
          {lista.map((v) => (
            <a key={v.uid} class="boton" href={enlaceGoogle(v)} target="_blank" rel="noreferrer">Google Calendar: {v.que === 'devolucion' ? 'devolución' : 'garantía'}, {textoFecha(v.fecha)}</a>
          ))}
          <p class="gris">Google Calendar no abre archivos desde el móvil. Con estos botones solo se añade el último día, y la antelación del aviso la eliges allí.</p>
          <button type="button" class="enlace" onClick={() => setAbierto(false)}>Cerrar</button>
        </Dialogo>
      )}
    </>
  );
}

/** En Ajustes: los de todas las compras. */
export function CalendarioAjustes() {
  const { compras, hoy } = useApp();
  const lista = vencimientos(compras.filter((c) => !c.prueba), hoy);
  return (
    <section>
      <h2>Calendario</h2>
      <p>Un archivo .ics con todo lo que está en plazo, para importarlo en tu calendario. {AVISO}</p>
      <button type="button" class="boton" disabled={!lista.length} onClick={() => entregar(lista, hoy, `vencimientos-${hoy}.ics`)}>
        {lista.length ? `Exportar ${cuantos(lista.length, 'vencimiento', 'vencimientos')}` : 'No hay vencimientos'}
      </button>
      <p class="gris">No incluye las compras de prueba. El calendario no se entera de los cambios: si corriges una fecha, vuelve a exportar, y si devuelves o vendes algo, borra sus citas. En Google Calendar, impórtalo desde un ordenador y activa las notificaciones de ese calendario.</p>
    </section>
  );
}
