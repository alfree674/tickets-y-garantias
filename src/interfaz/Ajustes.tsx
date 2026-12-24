import { useEffect, useState } from 'preact/hooks';
import { claveDe, comparable, partes, type Aprendido } from '../datos/aprendido';
import { cargarDemo } from '../datos/demo';
import { maxFecha, textoFecha } from '../reglas/fechas';
import { cantidadTexto, REGLAS } from '../reglas/plazos';
import { REGLAS_RECLAMAR } from '../reglas/reclamar';
import { AvisoLey } from './AvisoLey';
import { CalendarioAjustes } from './Calendario';
import { useApp, volver } from './contexto';
import { Copias } from './Copias';
import { EstadoDrive } from './EstadoDrive';
import { cuantos, Dialogo, Flecha } from './piezas';

export function Ajustes() {
  const { almacen, compras, hoy, vigilancia, recargar, avisar } = useApp();
  const [borrando, setBorrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { document.title = 'Ajustes, Archivo'; }, []);
  const prueba = compras.filter((c) => c.prueba).length;
  const ultima = maxFecha(vigilancia?.fecha ?? '', ...REGLAS.map((r) => r.ultimaComprobacion));
  return (
    <main class="ajustes">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver()}><Flecha /></button>
        <h1>Ajustes</h1>
      </header>
      <DriveAjustes />
      <Copias />
      <Lecciones />
      <CalendarioAjustes />
      <section>
        <h2>Plazos legales</h2>
        <p>Son orientativos y valen para España. Comparados con el texto oficial por última vez el {textoFecha(ultima)}. Se hace cada mes.</p>
        <AvisoLey />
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
        <h3>Al reclamar</h3>
        <p>Solo se usan al preparar una reclamación. No cambian las fechas de tus compras.</p>
        <ul class="reglas">
          {REGLAS_RECLAMAR.map((r) => (
            <li key={r.id}>
              <b>{cantidadTexto(r.cantidad, r.unidad)}</b>
              <div>{r.titulo}<span class="gris">Cuenta desde: {r.cuentaDesde}. <a href={r.fuente} target="_blank" rel="noreferrer">{r.norma}</a></span></div>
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
      <section class="gris version">Versión {__VERSION__}</section>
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

/** Lo que la app ha aprendido de las correcciones, para poder quitarlo. */
function Lecciones() {
  const { almacen, estado } = useApp();
  const [sabe, setSabe] = useState<Aprendido>({});
  useEffect(() => { almacen.aprendido().then(setSabe).catch(() => {}); }, [estado.version, estado.ultima]);
  const lista = Object.entries(sabe).filter(([, e]) => e.bien !== null).sort(([, a], [, b]) => (a.cuando < b.cuando ? 1 : -1));
  return (
    <section>
      <h2>Lectura de tickets</h2>
      <p>{lista.length ? 'Cuando corriges un nombre mal leído, la app lo recuerda. Si algo ya no te sirve, quítalo.' : 'Cuando corrijas un nombre mal leído, la app lo recordará para los próximos tickets. Todavía no hay ninguno.'}</p>
      {lista.length > 0 && (
        <details class="lecciones">
          <summary>{cuantos(lista.length, 'corrección aprendida', 'correcciones aprendidas')}</summary>
          <ul>
            {lista.map(([k, e]) => {
              const { tipo, leido } = partes(k);
              return (
                <li key={k}>
                  <span>{comparable(e.bien!) === leido ? <><b>{e.bien}</b> está bien así</> : <>Si lee «{leido}», pone <b>{e.bien}</b></>}{tipo === 'tienda' && <span class="gris"> Tienda</span>}</span>
                  <button type="button" class="enlace" aria-label={`Quitar ${leido}`} onClick={async () => {
                    await almacen.aprender({ [claveDe(tipo, leido)]: { bien: null, cuando: new Date().toISOString() } });
                    setSabe(await almacen.aprendido());
                  }}>Quitar</button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

function DriveAjustes() {
  const { nube, estado: e, avisar } = useApp();
  const [preguntando, setPreguntando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  if (!e.configurado)
    return (
      <section>
        <h2>Google Drive</h2>
        <p>Todavía no está preparado: falta el identificador de Google Cloud. Mientras tanto todo se guarda solo en este navegador. No metas tickets reales.</p>
      </section>
    );
  return (
    <section>
      <h2>Google Drive</h2>
      {e.cuenta && <p>Conectado con {e.cuenta.correo}.</p>}
      <EstadoDrive />
      {!e.cuenta && <p class="gris">La app crea una carpeta y solo puede ver lo que ella guarda ahí, no el resto de tu Drive. Si aquí ya hay compras tuyas, se subirán. Las de prueba no.</p>}
      {e.cuenta && (
        <>
          <p class="gris">{e.ultima ? `Última vez al día: ${new Date(e.ultima).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' })}. ` : ''}En este dispositivo se quedan los datos y unas miniaturas. Las fotos enteras se descargan al abrirlas.</p>
          <button type="button" class="boton" disabled={e.fase === 'trabajando' || ocupado} onClick={() => (e.fase === 'sin-permiso' ? nube.conectar() : void nube.sincronizar())}>Sincronizar ahora</button>{' '}
          <button type="button" class="boton" disabled={ocupado} onClick={() => setPreguntando(true)}>Desconectar</button>
        </>
      )}
      {preguntando && (
        <Dialogo titulo="¿Desconectar este dispositivo?" cerrar={() => setPreguntando(false)}>
          <p>Tus compras se quitan de este dispositivo y siguen en Drive. Vuelven al conectar otra vez.</p>
          <button type="button" class="boton" disabled={ocupado} onClick={async () => {
            setOcupado(true);
            const bien = await nube.desconectar().catch(() => false);
            setOcupado(false);
            setPreguntando(false);
            avisar(bien ? 'Dispositivo desconectado.' : 'No se ha desconectado, porque queda algo sin subir. Revisa la conexión o haz antes una copia.');
          }}>{ocupado ? 'Comprobando' : 'Desconectar'}</button>
          <button type="button" class="enlace" onClick={() => setPreguntando(false)}>Cancelar</button>
        </Dialogo>
      )}
    </section>
  );
}
