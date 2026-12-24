import { useEffect, useState } from 'preact/hooks';
import type { Sinc } from '../datos/almacen';
import { idsDeArchivos, type Compra } from '../datos/modelo';
import { escribirPrecio } from '../datos/texto';
import { esFecha, textoFecha } from '../reglas/fechas';
import { useApp, volver } from './contexto';
import { cuantos, Flecha } from './piezas';

const fecha = (f: string | null) => (f && esFecha(f) ? textoFecha(f) : '');

/** Los datos de una compra como lista, para poner dos versiones una al lado de otra. */
function datos(c: Compra): Map<string, string> {
  const m = new Map<string, string>();
  const d = c.condiciones.devolucion;
  m.set('Tienda', c.tienda);
  m.set('Fecha de compra', fecha(c.fecha));
  m.set('Dónde', c.canal === 'online' ? 'Online' : 'En persona');
  m.set('Quién lo vende', c.vendedor === 'particular' ? 'Un particular' : 'Una tienda');
  m.set('Devolución de la tienda', d.tipo === 'dias' ? `${d.dias} días desde la ${d.desde}` : d.tipo === 'hasta' ? `Hasta el ${fecha(d.fecha)}` : d.tipo === 'no' ? 'No admite' : 'No se sabe');
  m.set('Garantía de la tienda', c.condiciones.garantiaMeses ? `${c.condiciones.garantiaMeses} meses` : '');
  m.set('Condiciones', c.condiciones.texto);
  m.set('Copiadas el día', fecha(c.condiciones.consultadas));
  m.set('Archivos', String(idsDeArchivos(c).length));
  c.productos.forEach((p, i) => {
    const k = (t: string) => (c.productos.length > 1 ? `${t} (${i + 1})` : t);
    m.set(k('Producto'), p.nombre);
    m.set(k('Precio'), p.centimos === null ? '' : escribirPrecio(p.centimos));
    m.set(k('Entrega'), fecha(p.entrega));
    m.set(k('Estado'), `${p.estado === 'segunda' ? 'Segunda mano' : 'Nuevo'}${p.salida ? `, ${p.salida.tipo} el ${fecha(p.salida.fecha)}` : ''}`);
    m.set(k('Tipo'), p.clase === 'digital' ? 'Digital' : 'Un objeto');
    m.set(k('Sin devolución'), p.sinDesistimiento ?? '');
    m.set(k('Garantía comercial'), p.comercial ? `${p.comercial.meses} meses ${p.comercial.quien}` : '');
    m.set(k('Categoría'), p.categoria);
    m.set(k('Número de serie'), p.serie);
    m.set(k('Notas'), p.notas);
    m.set(k('Reparaciones'), p.reparaciones.map((r) => `${fecha(r.desde)} a ${r.hasta ? fecha(r.hasta) : 'hoy'}, ${r.enGarantia ? 'en garantía' : 'pagada'}${r.notas && ` (${r.notas})`}`).join('; '));
    p.incidencias.forEach((x, n) => m.set(k(`Fallo ${n + 1}`), [
      `${fecha(x.visto)}: ${x.problema || 'devolución'}`,
      `pides ${x.pide}, con ${x.base}${x.motivo ? `, ${x.motivo}` : ''}`,
      x.enviada && `enviada el ${fecha(x.enviada)}`,
      ...x.notas.map((y) => `${fecha(y.fecha)}: ${y.texto}`),
      x.cerrada && `cerrada el ${fecha(x.cerrada.fecha)}, ${x.cerrada.resultado}`,
      `${x.archivos.length} archivos`,
      x.carta && `carta: ${x.carta}`,
    ].filter(Boolean).join('. ')));
    m.set(k('Devolución corregida'), fecha(p.correcciones.devolucion));
    m.set(k('Garantía corregida'), fecha(p.correcciones.garantia));
    m.set(k('Documentos'), cuantos(p.docs.garantia.length + p.docs.montaje.length + p.docs.uso.length, 'archivo', 'archivos'));
  });
  return m;
}

export function Conflicto({ id }: { id: string }) {
  const { nube, estado, compras, avisar } = useApp();
  const [otra, setOtra] = useState<Sinc['conflicto'] | undefined>();
  useEffect(() => { document.title = 'Elegir versión, Archivo'; }, []);
  useEffect(() => { void nube.conflicto(id).then(setOtra); }, [id, estado.version, estado.conflictos.length]);
  const aqui = compras.find((c) => c.id === id);
  if (otra === undefined) return null;
  const elegir = async (que: 'aqui' | 'drive') => {
    await nube.resolver(id, que);
    avisar('Hecho.');
    location.replace('#/');
  };
  const a = aqui && datos(aqui);
  const b = otra?.sobre.compra && datos(otra.sobre.compra);
  const claves = a && b ? [...new Set([...a.keys(), ...b.keys()])].filter((k) => (a.get(k) ?? '') !== (b.get(k) ?? '')) : [];
  return (
    <main class="conflicto">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver()}><Flecha /></button>
        <h1>Elegir versión</h1>
      </header>
      {!otra || !aqui ? (
        <p class="sub">Esta compra ya está al día.</p>
      ) : (
        <>
          <p class="sub">«{aqui.productos[0].nombre}» {b ? 'se ha cambiado en este dispositivo y en otro. Solo puede quedar una versión.' : 'se ha borrado en otro dispositivo, pero aquí la habías cambiado.'}</p>
          {b && (
            <table>
              <thead><tr><td /><th scope="col">Aquí</th><th scope="col">En Drive</th></tr></thead>
              <tbody>
                {claves.map((k) => <tr key={k}><th scope="row">{k}</th><td>{a!.get(k) || 'Nada'}</td><td>{b.get(k) || 'Nada'}</td></tr>)}
                {claves.length === 0 && <tr><th scope="row">Archivos</th><td colSpan={2}>Son archivos distintos</td></tr>}
              </tbody>
            </table>
          )}
          <div class="elegir-version">
            <button type="button" class="boton" onClick={() => elegir('aqui')}>{b ? 'Quedarme con la de aquí' : 'Conservarla'}</button>
            <button type="button" class="boton" onClick={() => elegir('drive')}>{b ? 'Quedarme con la de Drive' : 'Borrarla también aquí'}</button>
          </div>
        </>
      )}
    </main>
  );
}
