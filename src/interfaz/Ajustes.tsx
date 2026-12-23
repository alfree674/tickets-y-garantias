import { useEffect, useState } from 'preact/hooks';
import { cargarDemo } from '../datos/demo';
import { maxFecha, textoFecha } from '../reglas/fechas';
import { cantidadTexto, REGLAS, reglasSinComprobar } from '../reglas/plazos';
import { useApp, volver } from './contexto';
import { cuantos, Dialogo, Flecha } from './piezas';

export function Ajustes() {
  const { almacen, compras, hoy, recargar, avisar } = useApp();
  const [borrando, setBorrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { document.title = 'Ajustes, Archivo'; }, []);
  const prueba = compras.filter((c) => c.prueba).length;
  const ultima = maxFecha(...REGLAS.map((r) => r.ultimaComprobacion));
  return (
    <main class="ajustes">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver()}><Flecha /></button>
        <h1>Ajustes</h1>
      </header>
      <section>
        <h2>Plazos legales</h2>
        <p>Son orientativos y valen para España. Comprobados por última vez el {textoFecha(ultima)}.</p>
        {reglasSinComprobar(hoy) && <p class="discrepancia">Hace más de 6 meses que no se comprueban. Puede que la ley haya cambiado.</p>}
        <ul class="reglas">
          {REGLAS.map((r) => (
            <li key={r.id}>
              <b>{cantidadTexto(r.cantidad, r.unidad)}</b>
              <div>
                {r.titulo}
                {r.minimoPactable && `. Se puede pactar menos, mínimo ${cantidadTexto(r.minimoPactable, r.unidad)}`}
                {!r.aprobada && <span class="pendiente">Pendiente de aprobar: no se aplica</span>}
                <span class="gris">
                  Compras {r.vigenteHasta ? `del ${textoFecha(r.vigenteDesde)} al ${textoFecha(r.vigenteHasta)}` : `desde el ${textoFecha(r.vigenteDesde)}`}. <a href={r.fuente} target="_blank" rel="noreferrer">{r.norma}</a>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Datos de prueba</h2>
        <p>{prueba ? `Hay ${cuantos(prueba, 'compra', 'compras')} de prueba. Al borrarlas no se toca lo que hayas añadido tú.` : 'Compras inventadas para ver cómo funciona la app.'}</p>
        <button type="button" class="boton" disabled={ocupado} onClick={async () => {
          if (prueba) return setBorrando(true);
          setOcupado(true);
          try { await cargarDemo(almacen, hoy); avisar('Datos de prueba cargados.'); } catch { avisar('No se han podido cargar los datos de prueba.'); }
          await recargar();
          setOcupado(false);
        }}>{prueba ? 'Borrar los datos de prueba' : ocupado ? 'Cargando' : 'Cargar datos de prueba'}</button>
      </section>
      <section>
        <h2>Dónde se guarda</h2>
        <p>De momento, solo en este navegador. Si borras sus datos, se pierde todo. Hasta que se conecte Google Drive, no metas tickets reales.</p>
        <p class="gris">Versión {__VERSION__}</p>
      </section>
      {borrando && (
        <Dialogo titulo="¿Borrar los datos de prueba?" cerrar={() => setBorrando(false)}>
          <p>Se borran {cuantos(prueba, 'compra', 'compras')} de prueba, con los cambios que les hayas hecho.</p>
          <button type="button" class="boton" onClick={async () => { await almacen.borrarPrueba(); await recargar(); setBorrando(false); }}>Borrar</button>
          <button type="button" class="enlace" onClick={() => setBorrando(false)}>Cancelar</button>
        </Dialogo>
      )}
    </main>
  );
}
