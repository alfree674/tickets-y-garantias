import { useEffect, useRef, useState } from 'preact/hooks';
import { incidenciaVacia, MOTIVOS, type Archivo, type Compra, type Incidencia, type Motivo, type Producto } from '../datos/modelo';
import { pareceTarjeta } from '../datos/texto';
import { esFecha } from '../reglas/fechas';
import { cobertura, opcionesPide, pideMotivo, type Cobertura } from '../reglas/reclamar';
import { useApp, volver } from './contexto';
import { Campo, Elegir, Flecha, Hoja, Mas, Opciones } from './piezas';

/** Deja la incidencia de acuerdo con lo que se puede reclamar y pedir. */
function ajustar(i: Incidencia, p: Producto, { vias }: Cobertura): Incidencia {
  const base = vias.some((v) => v.base === i.base) ? i.base : (vias[0]?.base ?? 'ninguna');
  const pide = opcionesPide(base, p);
  return { ...i, base, pide: pide.some(([k]) => k === i.pide) ? i.pide : pide[0][0] };
}

/** Apuntar un fallo nuevo o cambiar los datos de uno. */
export function Fallo({ compra: c, producto: p, incidencia }: { compra: Compra; producto: Producto; incidencia?: Incidencia }) {
  const { hoy, guardar } = useApp();
  const [i, setI] = useState<Incidencia>(() => incidencia ?? incidenciaVacia(hoy));
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const nuevos = useRef(new Map<string, Archivo>());
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { document.title = `Algo falla: ${p.nombre}, Archivo`; }, []);

  const errorVisto = !esFecha(i.visto) ? 'Pon qué día apareció.' : i.visto > hoy ? 'Esta fecha aún no ha llegado.' : i.visto < c.fecha ? 'No puede ser anterior a la compra.' : '';
  const cob = errorVisto ? null : cobertura(c, p, i.visto, hoy);
  const x = cob ? ajustar(i, p, cob) : i;
  const via = cob?.vias.find((v) => v.base === x.base);
  const devolver = x.base === 'desistir' || x.base === 'politica';
  const errorProblema = pareceTarjeta(x.problema) ? 'Parece un número de tarjeta. Quítalo: la app no debe guardarlo.' : !devolver && !x.problema.trim() ? 'Cuenta qué le pasa.' : '';
  const conMotivo = pideMotivo(x.base, x.pide);
  const errorMotivo = conMotivo && !x.motivo ? 'Elige un motivo. Si no encaja ninguno, pide antes la reparación.' : '';
  const cambiar = (y: Partial<Incidencia>) => setI({ ...x, ...y });

  const enviar = async (e: Event) => {
    e.preventDefault();
    setIntentado(true);
    if (errorVisto || errorProblema || errorMotivo) {
      requestAnimationFrame(() => {
        const campo = form.current?.querySelector('.error')?.closest('.campo');
        campo?.scrollIntoView({ block: 'center' });
        campo?.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true });
      });
      return;
    }
    setGuardando(true);
    const copia = structuredClone(c);
    const lista = copia.productos.find((y) => y.id === p.id)!.incidencias;
    const esta = { ...x, problema: x.problema.trim(), motivo: conMotivo ? x.motivo : null };
    const n = lista.findIndex((y) => y.id === x.id);
    if (n < 0) lista.push(esta);
    else lista[n] = esta;
    const g = await guardar(copia, [...nuevos.current.values()]);
    setGuardando(false);
    if (!g) return;
    if (incidencia) volver(`/fallo/${c.id}/${p.id}/${x.id}`);
    else location.replace(`#/fallo/${c.id}/${p.id}/${x.id}`);
  };

  return (
    <main class="reclamar">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver(`/producto/${c.id}/${p.id}`)}><Flecha /></button>
        <h1>Algo falla</h1>
      </header>
      <p class="sub">{p.nombre}</p>
      <form class="una" ref={form} onSubmit={enviar} noValidate>
        <section>
          <Campo titulo="Qué le pasa" error={intentado ? errorProblema : ''} ayuda="Con tus palabras. Saldrá en la carta.">
            <textarea rows={3} value={x.problema} onInput={(e) => cambiar({ problema: e.currentTarget.value })} />
          </Campo>
          <Campo titulo="Desde qué día" error={errorVisto} ayuda="Cuenta el día en que apareció, no el día en que reclamas.">
            <input type="date" min={c.fecha} max={hoy} value={x.visto} onInput={(e) => cambiar({ visto: e.currentTarget.value })} />
          </Campo>
          <span class="titulo">Fotos del problema</span>
          <div class="hojas">
            {x.archivos.map((id, n) => (
              <div class="mini" key={id}>
                <Hoja id={id} nuevos={nuevos.current} />
                <button type="button" aria-label={`Quitar archivo ${n + 1}`} onClick={() => cambiar({ archivos: x.archivos.filter((y) => y !== id) })}>Quitar</button>
              </div>
            ))}
            <Elegir uso="documento" varios clase="hueco falta" etiqueta="Añadir foto del problema" alElegir={(a) => {
              for (const y of a) nuevos.current.set(y.id, y);
              setI((v) => ({ ...v, archivos: [...v.archivos, ...a.map((y) => y.id)] }));
            }}><Mas /></Elegir>
          </div>
        </section>

        {cob && (
          <section aria-live="polite">
            <h2>{cob.vias.length ? 'Puedes reclamar' : 'No está cubierto'}</h2>
            {cob.vias.length > 0 && (
              <fieldset class="vias">
                <legend class="oculto">Cómo quieres reclamar</legend>
                {cob.vias.map((v) => (
                  <label key={v.base}>
                    <input type="radio" name="via" checked={v.base === x.base} onChange={() => setI(ajustar({ ...x, base: v.base }, p, cob))} />
                    <span><b>{v.titulo}</b><span class="gris">{v.detalle}</span></span>
                  </label>
                ))}
              </fieldset>
            )}
            {cob.notas.map((n) => <p class="nota-cobertura" key={n}>{n}</p>)}
            {x.base === 'legal' && !cob.presuncion && <p class="nota-cobertura">Ha pasado el plazo en el que se presume que el defecto venía de origen. La tienda puede pedirte que lo demuestres, por ejemplo con un informe de un técnico.</p>}
            {!cob.vias.length && <p class="nota-cobertura">Puedes apuntarlo igualmente y preguntar si lo reparan y cuánto cuesta.</p>}
            <p class="gris">Es orientativo. No cubre golpes, mal uso ni desgaste normal.</p>
          </section>
        )}

        {via && !devolver && (
          <section>
            <h2>Qué pides</h2>
            <Opciones titulo="Pides" nombre="pide" valor={x.pide} opciones={opcionesPide(x.base, p)} alCambiar={(pide) => cambiar({ pide })} />
            {conMotivo && (
              <Campo titulo="Motivo" error={intentado ? errorMotivo : ''} ayuda="La ley da primero la reparación o el cambio. Para pedir dinero tiene que darse uno de estos casos.">
                <select value={x.motivo ?? ''} onChange={(e) => cambiar({ motivo: (e.currentTarget.value || null) as Motivo | null })}>
                  <option value="">Elige uno</option>
                  {Object.entries(MOTIVOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </Campo>
            )}
          </section>
        )}
        <div class="barra">
          <button class="boton lleno-azul" disabled={guardando}>{guardando ? 'Guardando' : incidencia ? 'Guardar' : 'Preparar la carta'}</button>
        </div>
      </form>
    </main>
  );
}
