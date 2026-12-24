import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Remitente } from '../datos/almacen';
import { SesionCaducada, SinConexion } from '../datos/drive/api';
import { MOTIVOS, reparacionVacia, RESULTADOS, type Archivo, type Compra, type Incidencia, type Producto, type Resultado } from '../datos/modelo';
import { pareceTarjeta } from '../datos/texto';
import { hacerCarta, hacerRecordatorio, type Carta } from '../reclamar/carta';
import { esFecha, textoFecha, type Fecha } from '../reglas/fechas';
import { cobertura, estadoIncidencia, plazoRespuesta } from '../reglas/reclamar';
import { compartir, descargar, sePuedeCompartir } from './compartir';
import { useApp, volver } from './contexto';
import { Campo, cuantos, Dialogo, Elegir, Flecha, Hoja, Mas } from './piezas';

const PIDE = { reparacion: 'Reparación', sustitucion: 'Otro igual', rebaja: 'Una rebaja', dinero: 'El dinero' };
const VIA = { desistir: 'Devolución sin dar motivos', politica: 'Devolución según las condiciones', legal: 'Garantía legal', repetida: 'Mismo fallo tras repararlo', tienda: 'Garantía de la tienda', comercial: 'Garantía comercial', corregida: 'Garantía', ninguna: 'Sin garantía' };
const AYUDA = 'https://administracion.gob.es/pag_Home/es/Tu-espacio-europeo/derechos-obligaciones/ciudadanos/consumidores/compraventa/resolucion-conflictos';
const TARJETA = 'Parece un número de tarjeta. Quítalo: la app no debe guardarlo.';

export function Reclamacion({ compra: c, producto: p, incidencia: i }: { compra: Compra; producto: Producto; incidencia: Incidencia }) {
  const { almacen, hoy, guardar } = useApp();
  const [yo, setYo] = useState<Remitente | null>(null);
  const [dialogo, setDialogo] = useState<'' | 'cerrar' | 'borrar' | 'enviada' | 'reparar' | 'devuelto'>('');
  const [nota, setNota] = useState('');
  useEffect(() => { document.title = `Reclamación de ${p.nombre}, Archivo`; void almacen.remitente().then(setYo, () => setYo({ nombre: '', contacto: '' })); }, []);

  const cambiar = (f: (i: Incidencia, p: Producto) => void, nuevos?: Archivo[]) => {
    const copia = structuredClone(c);
    const q = copia.productos.find((x) => x.id === p.id)!;
    f(q.incidencias.find((x) => x.id === i.id)!, q);
    return guardar(copia, nuevos);
  };
  if (!yo) return null;
  const e = estadoIncidencia(c, p, i, hoy);
  const respuesta = plazoRespuesta(c, i);
  const tarde = !i.cerrada && !!respuesta && respuesta.fecha < hoy;
  const enTaller = p.reparaciones.find((r) => r.incidencia === i.id && !r.hasta);
  const otraFuera = p.reparaciones.some((r) => !r.hasta && r.incidencia !== i.id);
  const reparaciones = p.reparaciones.filter((r) => r.incidencia === i.id);
  const devolver = i.base === 'desistir' || i.base === 'politica';
  // Lo que se tarda en enviarla puede dejarla fuera de plazo.
  const fuera = !i.enviada && !i.cerrada && i.base !== 'ninguna' && !cobertura(c, p, i.visto, hoy).vias.some((v) => v.base === i.base);
  const pasos: { fecha: Fecha; texto: string; nota?: number }[] = [
    { fecha: i.visto, texto: 'Aparece el fallo.' },
    ...(i.enviada ? [{ fecha: i.enviada, texto: 'Reclamación enviada.' }] : []),
    ...reparaciones.flatMap((r) => [{ fecha: r.desde, texto: 'Entregado para reparar.' }, ...(r.hasta ? [{ fecha: r.hasta, texto: 'De vuelta en casa.' }] : [])]),
    ...i.notas.map((n, k) => ({ ...n, nota: k })),
    ...(i.cerrada ? [{ fecha: i.cerrada.fecha, texto: `${RESULTADOS[i.cerrada.resultado]}.` }] : []),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));

  return (
    <main class="reclamar">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver(`/producto/${c.id}/${p.id}`)}><Flecha /></button>
        <h1>Reclamación</h1>
        {!i.cerrada && !i.enviada && <a class="boton" href={`#/fallo/${c.id}/${p.id}/${i.id}/editar`}>Editar</a>}
      </header>
      <p class={`situacion ${e.aviso ? 'aviso' : ''}`} role="status">{e.texto}</p>
      {fuera && <p class="discrepancia fuera">Con los datos de hoy, esta vía ya no vale. Pulsa «Editar» para ver qué puedes pedir ahora.</p>}

      <section>
        <dl class="datos">
          <div><dt>Producto</dt><dd><a href={`#/producto/${c.id}/${p.id}`}>{p.nombre}</a></dd></div>
          {i.problema && <div><dt>Problema</dt><dd>{i.problema}</dd></div>}
          <div><dt>Con qué</dt><dd>{VIA[i.base]}</dd></div>
          {i.base !== 'ninguna' && <div><dt>Pides</dt><dd>{PIDE[i.pide]}{i.motivo && `. ${MOTIVOS[i.motivo]}`}</dd></div>}
        </dl>
      </section>

      {!i.cerrada && !i.enviada && <Enviar c={c} p={p} i={i} yo={yo} setYo={setYo} cambiar={cambiar} enviada={() => setDialogo('enviada')} />}

      {!i.cerrada && tarde && (
        <section>
          <h2>Insistir</h2>
          <p>El plazo ha pasado. Este recordatorio incluye lo que ya enviaste.</p>
          <Mensaje key={i.enviada} carta={hacerRecordatorio(c, p, i, yo, hoy)} />
        </section>
      )}

      <section>
        <h2>Qué ha pasado</h2>
        <ol class="pasos">
          {pasos.map((x, k) => (
            <li key={k}>
              <span class="gris">{textoFecha(x.fecha)}</span>
              <span>{x.texto}</span>
              {x.nota !== undefined && !i.cerrada && <button type="button" class="enlace" aria-label={`Quitar la nota: ${x.texto}`} onClick={() => cambiar((y) => { y.notas.splice(x.nota!, 1); })}>Quitar</button>}
            </li>
          ))}
        </ol>
        {!i.cerrada && (
          <>
            <Campo titulo="Apuntar algo" error={pareceTarjeta(nota) ? TARJETA : ''} ayuda="Por ejemplo, qué te han contestado y el número de la reclamación.">
              <textarea rows={2} value={nota} onInput={(ev) => setNota(ev.currentTarget.value)} />
            </Campo>
            <div class="botones">
              <button type="button" class="boton" disabled={!nota.trim() || pareceTarjeta(nota)} onClick={async () => { if (await cambiar((y) => { y.notas.push({ fecha: hoy, texto: nota.trim() }); })) setNota(''); }}>Guardar nota</button>
              {!devolver && (enTaller
                ? <button type="button" class="boton" onClick={() => setDialogo('devuelto')}>Ya me lo han devuelto</button>
                : !otraFuera && <button type="button" class="boton" onClick={() => setDialogo('reparar')}>Lo entrego para reparar</button>)}
            </div>
          </>
        )}
      </section>

      <Documentos c={c} p={p} i={i} cambiar={cambiar} />

      {i.enviada && (
        <section>
          <details>
            <summary>Ver lo que enviaste</summary>
            <pre class="enviado">{i.carta ?? ''}</pre>
          </details>
        </section>
      )}

      {!i.cerrada && c.vendedor === 'profesional' && (
        <section>
          <details open={tarde}>
            <summary>Si no lo resuelven</summary>
            <ol class="consejos">
              <li>Reclama siempre por escrito y guarda la respuesta.</li>
              {respuesta?.que === 'responder' && <li>La tienda tiene {respuesta.regla.cantidad} días para contestar a una reclamación. <a href={respuesta.regla.fuente} target="_blank" rel="noreferrer">{respuesta.regla.norma}</a></li>}
              <li>Pide la hoja de reclamaciones y preséntala en la oficina de consumo de tu ayuntamiento o comunidad. Es gratis.</li>
              <li>Si la empresa lo acepta, puede resolverlo una junta arbitral de consumo. También es gratis.</li>
            </ol>
            <p><a href={AYUDA} target="_blank" rel="noreferrer">Cómo resolver un conflicto de consumo, en la web del Gobierno</a></p>
          </details>
        </section>
      )}

      <section class="botones final">
        {i.cerrada
          ? <button type="button" class="boton" onClick={() => cambiar((y) => { y.cerrada = null; })}>Volver a abrirla</button>
          : <button type="button" class="boton" onClick={() => setDialogo('cerrar')}>Cerrar la reclamación</button>}
        <button type="button" class="enlace" onClick={() => setDialogo('borrar')}>Borrarla</button>
      </section>

      {dialogo === 'enviada' && (
        <ConFecha titulo="¿Cuándo la enviaste?" desde={i.visto} boton="Guardar" cerrar={() => setDialogo('')} nota="Se guarda el texto tal como está ahora."
          hacer={(f) => cambiar((y) => { y.carta = i.carta ?? hacerCarta(c, p, { ...i, enviada: f }, yo, hoy).texto; y.enviada = f; })} />
      )}
      {dialogo === 'reparar' && (
        <ConFecha titulo="Lo entrego para reparar" desde={i.visto} boton="Guardar" cerrar={() => setDialogo('')} nota={i.base === 'ninguna' ? 'Se apunta como reparación sin garantía: no alarga ningún plazo.' : 'Pide un justificante con la fecha y el problema. Mientras esté allí, la garantía legal no corre.'}
          hacer={(f) => cambiar((_, q) => { q.reparaciones.push({ ...reparacionVacia(f), enGarantia: i.base !== 'ninguna', incidencia: i.id }); })} />
      )}
      {dialogo === 'devuelto' && enTaller && (
        <ConFecha titulo="Ya me lo han devuelto" desde={enTaller.desde} boton="Guardar" cerrar={() => setDialogo('')} nota="Pide un justificante con la fecha y lo que han hecho. Si funciona, cierra después la reclamación."
          hacer={(f) => cambiar((_, q) => { q.reparaciones.find((r) => r.incidencia === i.id && !r.hasta)!.hasta = f; })} />
      )}
      {dialogo === 'cerrar' && <Cerrar i={i} abierta={enTaller?.desde ?? null} cerrar={() => setDialogo('')} hacer={(f, resultado) => cambiar((y, q) => {
        y.cerrada = { fecha: f, resultado };
        for (const r of q.reparaciones) if (r.incidencia === i.id && !r.hasta) r.hasta = f;
        if (resultado === 'dinero') q.salida = { tipo: 'devuelto', fecha: f };
      })} />}
      {dialogo === 'borrar' && (
        <Dialogo titulo="¿Borrar esta reclamación?" cerrar={() => setDialogo('')}>
          <p>Se borran la carta, las notas y sus {cuantos(i.archivos.length, 'archivo', 'archivos')}. No se puede recuperar. {reparaciones.length > 0 && 'Las reparaciones se conservan.'}</p>
          <button type="button" class="boton" onClick={async () => {
            const copia = structuredClone(c);
            const q = copia.productos.find((x) => x.id === p.id)!;
            q.incidencias = q.incidencias.filter((x) => x.id !== i.id);
            for (const r of q.reparaciones) if (r.incidencia === i.id) r.incidencia = null;
            if (await guardar(copia)) location.replace(`#/producto/${c.id}/${p.id}`);
          }}>Borrar</button>
          <button type="button" class="enlace" onClick={() => setDialogo('')}>Cancelar</button>
        </Dialogo>
      )}
    </main>
  );
}

function ConFecha(x: { titulo: string; desde: Fecha; boton: string; nota?: string; cerrar(): void; hacer(f: Fecha): Promise<unknown> }) {
  const { hoy } = useApp();
  const [f, setF] = useState(hoy);
  const vale = esFecha(f) && f >= x.desde && f <= hoy;
  return (
    <Dialogo titulo={x.titulo} cerrar={x.cerrar}>
      <Campo titulo="Qué día" error={vale ? '' : `Elige un día entre el ${textoFecha(x.desde)} y hoy.`}>
        <input type="date" min={x.desde} max={hoy} value={f} onInput={(e) => setF(e.currentTarget.value)} />
      </Campo>
      {x.nota && <p class="gris">{x.nota}</p>}
      <button type="button" class="boton lleno-azul" disabled={!vale} onClick={async () => { if (await x.hacer(f)) x.cerrar(); }}>{x.boton}</button>
      <button type="button" class="enlace" onClick={x.cerrar}>Cancelar</button>
    </Dialogo>
  );
}

function Cerrar(x: { i: Incidencia; abierta: Fecha | null; cerrar(): void; hacer(f: Fecha, r: Resultado): Promise<unknown> }) {
  const { hoy } = useApp();
  const [f, setF] = useState(hoy);
  const minimo = [x.i.visto, x.i.enviada ?? '', x.abierta ?? ''].sort().at(-1)!;
  const vale = esFecha(f) && f >= minimo && f <= hoy;
  return (
    <Dialogo titulo="Cómo ha acabado" cerrar={x.cerrar}>
      <Campo titulo="Qué día" error={vale ? '' : `Elige un día entre el ${textoFecha(minimo)} y hoy.`}>
        <input type="date" min={minimo} max={hoy} value={f} onInput={(e) => setF(e.currentTarget.value)} />
      </Campo>
      {x.abierta && <p class="gris">La reparación abierta acaba también ese día.</p>}
      {(Object.keys(RESULTADOS) as Resultado[]).map((r) => (
        <button type="button" key={r} class="boton" disabled={!vale} onClick={async () => { if (await x.hacer(f, r)) x.cerrar(); }}>{RESULTADOS[r]}</button>
      ))}
      <p class="gris">Si te devuelven el dinero, el producto pasa a «Devuelto».</p>
      <button type="button" class="enlace" onClick={x.cerrar}>Cancelar</button>
    </Dialogo>
  );
}

type Cambiar = (f: (i: Incidencia, p: Producto) => void, nuevos?: Archivo[]) => Promise<Compra | null>;

/** La carta, tus datos y las maneras de enviarla. */
function Enviar({ c, p, i, yo, setYo, cambiar, enviada }: { c: Compra; p: Producto; i: Incidencia; yo: Remitente; setYo(y: Remitente): void; cambiar: Cambiar; enviada(): void }) {
  const { almacen, hoy, avisar } = useApp();
  const plantilla = hacerCarta(c, p, i, yo, hoy);
  const [propio, setPropio] = useState(i.carta);
  const texto = propio ?? plantilla.texto;
  const guardarTexto = () => { if (propio !== i.carta && !pareceTarjeta(propio ?? '')) void cambiar((y) => { y.carta = propio; }); };
  const cambiarYo = (y: Remitente) => { setYo(y); almacen.guardarRemitente(y).catch(() => avisar('No se han podido guardar tus datos en este dispositivo.')); };
  return (
    <section>
      <h2>Carta</h2>
      <div class="remitente">
        <Campo titulo="Tu nombre y apellidos"><input autocomplete="name" value={yo.nombre} onInput={(e) => cambiarYo({ ...yo, nombre: e.currentTarget.value })} /></Campo>
        <Campo titulo="Tu teléfono o correo"><input autocomplete="off" value={yo.contacto} onInput={(e) => cambiarYo({ ...yo, contacto: e.currentTarget.value })} /></Campo>
      </div>
      <p class="ayuda">{propio === null ? 'Estos datos se recuerdan solo en este dispositivo. El texto de la carta se guarda con la compra.' : 'Has cambiado la carta a mano: si cambias tu nombre u otros datos, corrígelos también en el texto.'}</p>
      <Campo titulo="Texto" error={pareceTarjeta(texto) ? TARJETA : ''}>
        <textarea class="carta" rows={18} value={texto} onInput={(e) => setPropio(e.currentTarget.value)} onBlur={guardarTexto} />
      </Campo>
      {propio !== null && <button type="button" class="enlace" onClick={() => { setPropio(null); void cambiar((y) => { y.carta = null; }); }}>Volver al texto de la plantilla</button>}
      <Mensaje carta={{ ...plantilla, texto }} archivos={{ c, p, i }} oculto />
      <button type="button" class="boton lleno-azul ancho" onClick={enviada} disabled={pareceTarjeta(texto)}>Ya la he enviado</button>
    </section>
  );
}

/** Archivos que conviene adjuntar, con un nombre que se entienda. */
function paraAdjuntar(c: Compra, p: Producto, i: Incidencia): { id: string; nombre: string }[] {
  const n = (ids: string[], nombre: string) => ids.map((id, k) => ({ id, nombre: ids.length > 1 ? `${nombre}-${k + 1}` : nombre }));
  return [
    ...n(c.ticket, 'ticket'),
    ...(i.base === 'comercial' ? n(p.docs.garantia, 'garantia') : []),
    ...(['tienda', 'politica'].includes(i.base) ? n(c.condiciones.capturas, 'condiciones') : []),
    ...(i.base === 'desistir' ? [] : n(i.archivos, 'problema')),
  ];
}

const EXTENSION: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg' };

/** Botones para mandar un texto desde el móvil o el ordenador. La app nunca envía nada sola. */
function Mensaje({ carta, archivos, oculto }: { carta: Carta; archivos?: { c: Compra; p: Producto; i: Incidencia }; oculto?: boolean }) {
  const { almacen, avisar } = useApp();
  const [listos, setListos] = useState<File[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const lista = useMemo(() => (archivos ? paraAdjuntar(archivos.c, archivos.p, archivos.i) : []), [archivos?.c, archivos?.i]);
  useEffect(() => setListos(null), [lista]);

  // Se preparan antes de pulsar «Compartir»: el móvil solo deja compartir justo después de un toque.
  const preparar = async () => {
    setOcupado(true);
    try {
      const f: File[] = [];
      for (const { id, nombre } of lista) {
        const a = await almacen.archivo(id);
        if (a) f.push(new File([a.bytes], `${nombre}.${EXTENSION[a.tipo] ?? 'bin'}`, { type: a.tipo }));
      }
      if (f.length < lista.length) avisar(`${cuantos(lista.length - f.length, 'archivo ya no está', 'archivos ya no están')} en la app ni en Drive.`);
      setListos(f);
    } catch (e) {
      avisar(e instanceof SinConexion ? 'Hace falta conexión para traer las fotos de Drive.' : e instanceof SesionCaducada ? 'Entra en Google para traer las fotos de Drive.' : 'No se han podido preparar los archivos.');
    }
    setOcupado(false);
  };
  const todo = async () => {
    const { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter, configure } = await import('@zip.js/zip.js');
    configure({ useWebWorkers: false });
    const z = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
    await z.add('carta.txt', new TextReader(`${carta.asunto}\n\n${carta.texto}\n`));
    for (const f of listos!) await z.add(f.name, new Uint8ArrayReader(new Uint8Array(await f.arrayBuffer())));
    descargar(new File([await z.close()], 'reclamacion.zip', { type: 'application/zip' }));
  };
  const copiar = async (t: string, que: string) => {
    try {
      await navigator.clipboard.writeText(t);
      avisar(`${que} copiado.`);
    } catch {
      avisar('No se ha podido copiar. Selecciona el texto y cópialo a mano.');
    }
  };
  const correo = `mailto:?subject=${encodeURIComponent(carta.asunto)}&body=${encodeURIComponent(carta.texto.replace(/\n/g, '\r\n'))}`;
  return (
    <div class="enviar">
      {!oculto && <textarea class="carta" aria-label="Texto del recordatorio" rows={12} readOnly value={carta.texto} />}
      <div class="botones">
        <button type="button" class="boton" onClick={() => copiar(carta.texto, 'Texto')}>Copiar el texto</button>
        <a class="boton" href={correo}>Abrir en el correo</a>
      </div>
      {archivos && (lista.length ? (
        <>
          <p class="gris">El correo se abre sin archivos y sin dirección: ponlos tú. Hay {cuantos(lista.length, 'archivo', 'archivos')} para adjuntar.</p>
          {!listos ? <button type="button" class="boton" disabled={ocupado} onClick={preparar}>{ocupado ? 'Preparando' : 'Preparar los archivos'}</button> : (
            <div class="botones">
              {sePuedeCompartir(listos) && <button type="button" class="boton" onClick={async () => { if (!(await compartir({ files: listos, title: carta.asunto, text: carta.texto }))) avisar('No se ha podido compartir. Prueba a descargarlos.'); }}>Compartir texto y archivos</button>}
              <button type="button" class="boton" onClick={() => todo().catch(() => avisar('No se ha podido descargar.'))}>Descargar todo en un ZIP</button>
            </div>
          )}
          {listos && sePuedeCompartir(listos) && <p class="gris">Algunas apps cogen los archivos y no el texto. Si pasa, cópialo aparte.</p>}
        </>
      ) : <p class="gris">El correo se abre sin dirección: ponla tú.</p>)}
      {archivos && !archivos.c.ticket.length && <p class="discrepancia">Falta la foto del ticket. <a href={`#/documento/${archivos.c.id}/${archivos.p.id}/ticket`}>Añadirla</a></p>}
    </div>
  );
}

function Documentos({ c, p, i, cambiar }: { c: Compra; p: Producto; i: Incidencia; cambiar: Cambiar }) {
  const [quitar, setQuitar] = useState<string | null>(null);
  return (
    <section>
      <h2>Fotos y justificantes</h2>
      <div class="hojas">
        {i.archivos.map((id, n) => (
          <div class="mini" key={id}>
            <a href={`#/documento/${c.id}/${p.id}/fallo/${i.id}`} aria-label={`Ver archivo ${n + 1}`}><Hoja id={id} /></a>
            <button type="button" aria-label={`Quitar archivo ${n + 1}`} onClick={() => setQuitar(id)}>Quitar</button>
          </div>
        ))}
        <Elegir uso="documento" varios clase="hueco falta" etiqueta="Añadir foto o justificante" alElegir={async (a) => { await cambiar((y) => { y.archivos.push(...a.map((z) => z.id)); }, a); }}><Mas /></Elegir>
      </div>
      {quitar && (
        <Dialogo titulo="¿Quitar este archivo?" cerrar={() => setQuitar(null)}>
          <p>Se borra de la app y no se puede recuperar.</p>
          <button type="button" class="boton" onClick={async () => { if (await cambiar((y) => { y.archivos = y.archivos.filter((z) => z !== quitar); })) setQuitar(null); }}>Quitar</button>
          <button type="button" class="enlace" onClick={() => setQuitar(null)}>Cancelar</button>
        </Dialogo>
      )}
    </section>
  );
}
