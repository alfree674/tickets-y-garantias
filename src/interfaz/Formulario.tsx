import { useEffect, useRef, useState } from 'preact/hooks';
import { CATEGORIAS, compraVacia, MOTIVOS_SIN_DESISTIMIENTO, nuevoId, productoVacio, type Archivo, type Compra, type Condiciones, type MotivoSinDesistimiento, type Producto } from '../datos/modelo';
import { leerPrecio, precioEditable } from '../datos/texto';
import { validar } from '../datos/validar';
import type { Leido } from '../lectura/corregir';
import { esFecha, textoFecha } from '../reglas/fechas';
import { situacion } from '../reglas/plazos';
import { ir, useApp, useArchivo, volver } from './contexto';
import { Leer } from './Lectura';
import { Campo, Dialogo, Elegir, Flecha, Foto, Hoja, Mas, Opciones } from './piezas';

const numero = (t: string) => (t.trim() === '' ? null : Number(t));
const preciosDe = (c: Compra) => Object.fromEntries(c.productos.map((p) => [p.id, precioEditable(p.centimos)]));

export function Formulario({ compra }: { compra?: Compra }) {
  const { almacen, compras, hoy, guardar, recargar, avisar } = useApp();
  const [c, setC] = useState<Compra>(() => compra ?? compraVacia(hoy));
  const [precios, setPrecios] = useState<Record<string, string>>(() => preciosDe(c));
  // Los errores salen al intentar guardar y desaparecen según se corrigen.
  const [intentado, setIntentado] = useState(false);
  const errores = intentado ? validar(c, precios, hoy) : {};
  const [recuperado, setRecuperado] = useState(false);
  const [listo, setListo] = useState(!!compra);
  const [tocado, setTocado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [dialogo, setDialogo] = useState<'' | 'salir' | 'borrar'>('');
  const nuevos = useRef(new Map<string, Archivo>());
  /** Lo que salió del ticket, para aprender de lo que se cambie. */
  const [leido, setLeido] = useState<Leido>({ tienda: null, productos: {} });
  const cerrado = useRef(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => { document.title = compra ? 'Editar compra, Archivo' : 'Añadir compra, Archivo'; }, []);

  const conPrecios = (x: Compra): Compra => ({ ...x, productos: x.productos.map((p) => ({ ...p, centimos: leerPrecio(precios[p.id] ?? '') })) });

  // Compra nueva: recupera lo que quedó a medias.
  useEffect(() => {
    if (compra) return;
    almacen.borrador().then((b) => {
      if (b) {
        for (const a of b.archivos) nuevos.current.set(a.id, a);
        setC(b.compra);
        if (b.leido) setLeido(b.leido);
        setPrecios(preciosDe(b.compra));
        setRecuperado(true);
      }
    }).catch(() => {}).finally(() => setListo(true));
  }, []);

  // Y lo va guardando mientras se escribe.
  const apuntar = useRef(() => {});
  apuntar.current = () => {
    if (compra || !tocado || cerrado.current) return;
    almacen.guardarBorrador({ compra: conPrecios(c), archivos: [...nuevos.current.values()], leido }).catch(() => {});
  };
  useEffect(() => {
    if (!tocado) return;
    const t = setTimeout(() => apuntar.current(), 400);
    return () => clearTimeout(t);
  }, [c, precios, tocado]);
  useEffect(() => {
    const f = () => apuntar.current();
    document.addEventListener('visibilitychange', f);
    return () => { document.removeEventListener('visibilitychange', f); f(); };
  }, []);
  useEffect(() => {
    if (!compra || !tocado) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', f);
    return () => removeEventListener('beforeunload', f);
  }, [tocado]);

  const cambiar = (f: (c: Compra) => void) => {
    setTocado(true);
    setC((v) => { const x = structuredClone(v); f(x); return x; });
  };
  const enProducto = (id: string, f: (p: Producto) => void) => cambiar((x) => f(x.productos.find((p) => p.id === id)!));
  const enCondiciones = (f: (d: Condiciones) => void) => cambiar((x) => { f(x.condiciones); x.condiciones.consultadas ??= hoy; });
  const meter = (a: Archivo[], f: (c: Compra, ids: string[]) => void) => {
    for (const x of a) nuevos.current.set(x.id, x);
    cambiar((x) => f(x, a.map((z) => z.id)));
  };

  /** Recuerda lo corregido. Si falla no pasa nada: la compra ya está guardada. */
  const aprender = async (c: Compra): Promise<string> => {
    try {
      const { aprenderDe } = await import('../lectura/corregir');
      const nuevo = aprenderDe(leido, compra, c);
      const nombres = Object.values(nuevo).map((e) => e.bien!);
      if (!nombres.length) return '';
      await almacen.aprender(nuevo);
      return nombres.length === 1 ? `La próxima vez leerá «${nombres[0]}».` : `Ha aprendido ${nombres.length} nombres para la próxima vez.`;
    } catch {
      return '';
    }
  };

  const enviar = async (e: Event) => {
    e.preventDefault();
    setIntentado(true);
    if (Object.keys(validar(c, precios, hoy)).length) {
      requestAnimationFrame(() => {
        const primero = form.current?.querySelector('.error');
        const campo = primero?.closest('.campo');
        campo?.closest('details')?.setAttribute('open', '');
        campo?.scrollIntoView({ block: 'center' });
        campo?.querySelector<HTMLElement>('input, textarea, select')?.focus({ preventScroll: true });
      });
      return;
    }
    setGuardando(true);
    const limpia = conPrecios(c);
    limpia.tienda = limpia.tienda.trim();
    limpia.productos = limpia.productos.map((p) => ({ ...p, nombre: p.nombre.trim() }));
    const g = await guardar(limpia, [...nuevos.current.values()]);
    setGuardando(false);
    if (!g) return;
    cerrado.current = true;
    const sabe = await aprender(limpia);
    if (compra && sabe) avisar(sabe);
    if (compra) volver(`/producto/${g.id}/${g.productos[0].id}`);
    else {
      await almacen.guardarBorrador(null).catch(() => {});
      void navigator.storage?.persist?.();
      avisar(`Compra guardada.${sabe ? ` ${sabe}` : ''}`);
      if (g.productos.length > 1) ir('/');
      else location.replace(`#/producto/${g.id}/${g.productos[0].id}`);
    }
  };

  /** Hasta que se cambia el nombre, recuerda qué palabra no se reconoció. */
  const dudasDe = (p: Producto) => {
    const l = leido.productos[p.id];
    return l?.dudas.length && l.puesto === p.nombre ? `No se reconoce «${l.dudas.join('», «')}». Míralo en el ticket.` : undefined;
  };

  if (!listo) return null;
  const particular = c.vendedor === 'particular';
  const d = c.condiciones.devolucion;
  const tiendas = [...new Set(compras.map((x) => x.tienda))];
  const categorias = [...new Set([...CATEGORIAS, ...compras.flatMap((x) => x.productos.map((p) => p.categoria)).filter(Boolean)])];
  const miniaturas = (ids: string[], quitar: (id: string) => void) =>
    ids.map((id, i) => (
      <div class="mini" key={id}>
        <Hoja id={id} nuevos={nuevos.current} />
        <button type="button" onClick={() => quitar(id)} aria-label={`Quitar archivo ${i + 1}`}>Quitar</button>
      </div>
    ));

  return (
    <main class="formulario">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => (compra && tocado ? setDialogo('salir') : volver())}><Flecha /></button>
        <h1>{compra ? 'Editar' : 'Añadir'}</h1>
      </header>
      {recuperado && (
        <p class="recuperado">
          Esto es lo que dejaste a medias.{' '}
          <button type="button" class="enlace" onClick={async () => {
            nuevos.current.clear();
            const x = compraVacia(hoy);
            setC(x); setPrecios(preciosDe(x)); setIntentado(false); setTocado(false); setRecuperado(false); setLeido({ tienda: null, productos: {} });
            await almacen.guardarBorrador(null);
          }}>Empezar de cero</button>
        </p>
      )}
      <form ref={form} onSubmit={enviar} noValidate>
        <section class="ticket">
          <h2>Ticket</h2>
          <div class="hojas">
            {miniaturas(c.ticket, (id) => cambiar((x) => { x.ticket = x.ticket.filter((y) => y !== id); }))}
            <Elegir uso="documento" varios clase="hueco falta" alElegir={(a) => meter(a, (x, ids) => x.ticket.push(...ids))}><Mas /><span>{c.ticket.length ? 'Otra foto' : 'Foto o PDF'}</span></Elegir>
          </div>
          <p class="ayuda">Si sale el número de tu tarjeta, tápalo antes de hacer la foto. Después, comprueba que se lee bien.</p>
          {c.ticket.length > 0 && (
            <Leer ids={c.ticket} nuevos={nuevos.current} compra={conPrecios(c)} fechaTocada={!!compra || c.fecha !== hoy} usar={(x, l) => {
              setTocado(true);
              setLeido((v) => ({ tienda: l.tienda ?? v.tienda, productos: { ...v.productos, ...l.productos } }));
              setC(x);
              // Lo que se estuviera escribiendo en los precios se queda como estaba.
              setPrecios((v) => ({ ...preciosDe(x), ...Object.fromEntries(Object.entries(v).filter(([, t]) => t.trim())) }));
              avisar('Datos puestos. Revísalos antes de guardar.');
              document.querySelector('.columna')?.scrollIntoView();
            }} />
          )}
          {c.ticket.length > 0 && <Grande id={c.ticket[c.ticket.length - 1]} nuevos={nuevos.current} />}
        </section>

        <div class="columna">
          <section>
            <h2>Compra</h2>
            <Opciones titulo="Quién lo vende" nombre="vendedor" valor={c.vendedor} opciones={[['profesional', 'Una tienda'], ['particular', 'Un particular']]} alCambiar={(v) => cambiar((x) => {
              x.vendedor = v;
              if (v === 'particular') for (const p of x.productos) p.estado = 'segunda';
            })} />
            <Campo titulo={particular ? 'A quién' : 'Tienda'} error={errores.tienda}>
              <input list="tiendas" value={c.tienda} autocomplete="off" onInput={(e) => { const v = e.currentTarget.value; cambiar((x) => { x.tienda = v; }); }} />
            </Campo>
            <datalist id="tiendas">{tiendas.map((t) => <option key={t} value={t} />)}</datalist>
            <Campo titulo="Fecha de compra" error={errores.fecha}>
              <input type="date" max={hoy} value={c.fecha} onInput={(e) => { const v = e.currentTarget.value; cambiar((x) => { x.fecha = v; }); }} />
            </Campo>
            <Opciones titulo="Dónde" nombre="canal" valor={c.canal} opciones={[['fisica', 'En persona'], ['online', 'Online o por teléfono']]} alCambiar={(v) => cambiar((x) => { x.canal = v; })} />
          </section>

          {c.productos.map((p, i) => {
            const err = (k: string) => errores[`${p.id}.${k}`];
            const cambia = (f: (p: Producto) => void) => enProducto(p.id, f);
            return (
              <section key={p.id} class="producto">
                <div class="titular">
                  <h2>{c.productos.length > 1 ? `Producto ${i + 1}` : 'Producto'}</h2>
                  {c.productos.length > 1 && <button type="button" class="enlace" onClick={() => cambiar((x) => { x.productos = x.productos.filter((y) => y.id !== p.id); })}>Quitar</button>}
                </div>
                <div class="principal">
                  <div class="foto">
                    <Elegir uso="producto" etiqueta="Foto del producto" alElegir={(a) => meter(a, (x, ids) => { x.productos.find((y) => y.id === p.id)!.foto = ids[0]; })}>
                      {p.foto ? <Foto producto={p} nuevos={nuevos.current} /> : <><Mas /><span>Foto</span></>}
                    </Elegir>
                    {p.foto && <button type="button" class="enlace" onClick={() => cambia((x) => { x.foto = null; })}>Quitar foto</button>}
                  </div>
                  <div>
                    <Campo titulo="Qué es" error={err('nombre')} ayuda={dudasDe(p)} atencion>
                      <input value={p.nombre} autocomplete="off" onInput={(e) => { const v = e.currentTarget.value; cambia((x) => { x.nombre = v; }); }} />
                    </Campo>
                    <Campo titulo="Precio en euros" error={err('precio')}>
                      <input inputMode="decimal" value={precios[p.id] ?? ''} onInput={(e) => { const v = e.currentTarget.value; setTocado(true); setPrecios((x) => ({ ...x, [p.id]: v })); }} />
                    </Campo>
                  </div>
                </div>
                <Campo titulo="Fecha de entrega" error={err('entrega')} ayuda={c.canal === 'online' ? 'El plazo cuenta desde que lo recibes. Si aún no ha llegado, déjala vacía.' : 'Solo si te lo llevaron otro día.'}>
                  <input type="date" min={c.fecha} value={p.entrega ?? ''} onInput={(e) => { const v = e.currentTarget.value; cambia((x) => { x.entrega = v || null; }); }} />
                </Campo>
                <Campo titulo="Categoría">
                  <select value={p.categoria} onChange={(e) => { const v = e.currentTarget.value; cambia((x) => { x.categoria = v; }); }}>
                    <option value="">Sin categoría</option>
                    {categorias.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </Campo>
                <Opciones titulo="Estado" nombre={`estado-${p.id}`} valor={p.estado} opciones={[['nuevo', 'Nuevo'], ['segunda', 'Segunda mano']]} alCambiar={(v) => cambia((x) => { x.estado = v; })} />
                <div class="papeles">
                  {(['garantia', 'montaje', 'uso'] as const).map((t) => (
                    <div key={t}>
                      <span class="titulo">{{ garantia: 'Garantía', montaje: 'Montaje', uso: 'Uso' }[t]}</span>
                      <div class="hojas">
                        {miniaturas(p.docs[t], (id) => cambia((x) => { x.docs[t] = x.docs[t].filter((y) => y !== id); }))}
                        <Elegir uso="documento" varios clase="hueco falta" etiqueta={`Añadir ${t === 'garantia' ? 'garantía' : `instrucciones de ${t}`}`} alElegir={(a) => meter(a, (x, ids) => { x.productos.find((y) => y.id === p.id)!.docs[t].push(...ids); })}><Mas /></Elegir>
                      </div>
                    </div>
                  ))}
                </div>
                <details>
                  <summary>Más datos</summary>
                  <Opciones titulo="Qué tipo de producto es" nombre={`clase-${p.id}`} valor={p.clase} opciones={[['fisico', 'Un objeto'], ['digital', 'Digital']]} alCambiar={(v) => cambia((x) => { x.clase = v; })} />
                  {c.canal === 'online' && !particular && (
                    <Campo titulo="¿Se puede devolver?" ayuda="La ley quita los 14 días a algunos productos.">
                      <select value={p.sinDesistimiento ?? ''} onChange={(e) => { const v = e.currentTarget.value; cambia((x) => { x.sinDesistimiento = (v || null) as MotivoSinDesistimiento | null; }); }}>
                        <option value="">Sí, como cualquiera</option>
                        {Object.entries(MOTIVOS_SIN_DESISTIMIENTO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                      </select>
                    </Campo>
                  )}
                  <Campo titulo="Número de serie">
                    <input value={p.serie} autocomplete="off" onInput={(e) => { const v = e.currentTarget.value; cambia((x) => { x.serie = v; }); }} />
                  </Campo>
                  <Campo titulo="Garantía comercial, en meses" error={err('comercial')} ayuda="La que da la marca aparte de la legal. Déjalo vacío si no hay.">
                    <input type="number" inputMode="numeric" min="1" value={p.comercial?.meses ?? ''} onInput={(e) => { const n = numero(e.currentTarget.value); cambia((x) => { x.comercial = n === null ? null : { quien: x.comercial?.quien ?? '', meses: n }; }); }} />
                  </Campo>
                  {p.comercial && (
                    <Campo titulo="Quién la da">
                      <input value={p.comercial.quien} onInput={(e) => { const v = e.currentTarget.value; cambia((x) => { if (x.comercial) x.comercial.quien = v; }); }} />
                    </Campo>
                  )}
                  <Campo titulo="Notas" error={err('notas')}>
                    <textarea rows={3} value={p.notas} onInput={(e) => { const v = e.currentTarget.value; cambia((x) => { x.notas = v; }); }} />
                  </Campo>
                </details>
              </section>
            );
          })}
          <button type="button" class="boton otro" onClick={() => cambiar((x) => { x.productos.push({ ...productoVacio(), id: nuevoId(), estado: x.vendedor === 'particular' ? 'segunda' : 'nuevo' }); })}><Mas />Otro producto del mismo ticket</button>

          <section>
            <h2>{particular ? 'Lo acordado' : 'Condiciones de la tienda'}</h2>
            <p class="ayuda">{particular ? 'Entre particulares solo cuenta lo que hayáis acordado.' : 'Copia lo que decía la tienda el día de la compra. Si no lo sabes, déjalo así.'}</p>
            <Opciones titulo="Devolución" nombre="devolucion" valor={d.tipo} opciones={[['desconocida', 'No lo sé'], ['dias', 'Por días'], ['hasta', 'Hasta un día'], ['no', 'No admite']]} alCambiar={(v) => enCondiciones((x) => {
              x.devolucion = v === 'dias' ? { tipo: v, dias: 30, desde: 'compra' } : v === 'hasta' ? { tipo: v, fecha: '' } : { tipo: v };
            })} />
            {d.tipo === 'dias' && (
              <>
                <Campo titulo="Cuántos días" error={errores.devolucion}>
                  <input type="number" inputMode="numeric" min="1" value={d.dias || ''} onInput={(e) => { const n = Number(e.currentTarget.value); enCondiciones((x) => { if (x.devolucion.tipo === 'dias') x.devolucion.dias = n; }); }} />
                </Campo>
                <Opciones titulo="Contados desde" nombre="desde" valor={d.desde} opciones={[['compra', 'La compra'], ['entrega', 'La entrega']]} alCambiar={(v) => enCondiciones((x) => { if (x.devolucion.tipo === 'dias') x.devolucion.desde = v; })} />
              </>
            )}
            {d.tipo === 'hasta' && (
              <Campo titulo="Último día" error={errores.devolucion}>
                <input type="date" min={c.fecha} value={d.fecha} onInput={(e) => { const v = e.currentTarget.value; enCondiciones((x) => { x.devolucion = { tipo: 'hasta', fecha: v }; }); }} />
              </Campo>
            )}
            <Campo titulo={particular ? 'Garantía acordada, en meses' : 'Garantía de la tienda, en meses'} error={errores.garantiaMeses} ayuda={particular ? undefined : 'En segunda mano, la que pactaste.'}>
              <input type="number" inputMode="numeric" min="1" value={c.condiciones.garantiaMeses ?? ''} onInput={(e) => { const n = numero(e.currentTarget.value); enCondiciones((x) => { x.garantiaMeses = n; }); }} />
            </Campo>
            <Campo titulo="Texto de las condiciones" error={errores.condiciones}>
              <textarea rows={4} value={c.condiciones.texto} onInput={(e) => { const v = e.currentTarget.value; enCondiciones((x) => { x.texto = v; }); }} />
            </Campo>
            <span class="titulo">Capturas</span>
            <div class="hojas">
              {miniaturas(c.condiciones.capturas, (id) => cambiar((x) => { x.condiciones.capturas = x.condiciones.capturas.filter((y) => y !== id); }))}
              <Elegir uso="documento" varios clase="hueco falta" etiqueta="Añadir captura de las condiciones" alElegir={(a) => { meter(a, (x, ids) => { x.condiciones.capturas.push(...ids); x.condiciones.consultadas ??= hoy; }); }}><Mas /></Elegir>
            </div>
            {c.condiciones.consultadas && (
              <Campo titulo="Copiadas el día">
                <input type="date" max={hoy} value={c.condiciones.consultadas} onInput={(e) => { const v = e.currentTarget.value; if (v) cambiar((x) => { x.condiciones.consultadas = v; }); }} />
              </Campo>
            )}
          </section>

          <Resumen compra={c} />

          {compra && <button type="button" class="enlace borrar" onClick={() => setDialogo('borrar')}>Borrar esta compra</button>}
        </div>
        <div class="barra">
          <button class="boton lleno-azul" disabled={guardando}>{guardando ? 'Guardando' : 'Guardar'}</button>
        </div>
      </form>

      {dialogo === 'salir' && (
        <Dialogo titulo="¿Salir sin guardar?" cerrar={() => setDialogo('')}>
          <p>Se pierden los cambios que acabas de hacer.</p>
          <button type="button" class="boton" onClick={() => volver()}>Salir sin guardar</button>
          <button type="button" class="enlace" onClick={() => setDialogo('')}>Seguir editando</button>
        </Dialogo>
      )}
      {dialogo === 'borrar' && compra && (
        <Dialogo titulo="¿Borrar esta compra?" cerrar={() => setDialogo('')}>
          <p>Se borran {compra.productos.length > 1 ? `sus ${compra.productos.length} productos` : `«${compra.productos[0].nombre}»`}, las fotos y los documentos. No se puede recuperar.</p>
          <button type="button" class="boton" onClick={async () => { cerrado.current = true; await almacen.borrar(compra.id); location.replace('#/'); await recargar(); avisar('Compra borrada.'); }}>Borrar</button>
          <button type="button" class="enlace" onClick={() => setDialogo('')}>Cancelar</button>
        </Dialogo>
      )}
    </main>
  );
}

/** El último ticket en grande: en ordenador, al lado del formulario. */
function Grande({ id, nuevos }: { id: string; nuevos: Map<string, Archivo> }) {
  const { vista } = useArchivo(id, nuevos);
  return <div class="grande">{vista && vista.tipo !== 'application/pdf' ? <img class="hoja" src={vista.url} alt="" /> : <Hoja key={id} id={id} nuevos={nuevos} />}</div>;
}

/** Los plazos que saldrían con lo escrito hasta ahora. */
function Resumen({ compra: c }: { compra: Compra }) {
  const { hoy } = useApp();
  if (!esFecha(c.fecha)) return null;
  // Mientras se escribe puede haber números o fechas a medias: se dejan fuera del cálculo.
  const x = structuredClone(c);
  const d = x.condiciones.devolucion;
  if ((d.tipo === 'hasta' && !esFecha(d.fecha)) || (d.tipo === 'dias' && !(d.dias > 0 && d.dias <= 3650))) x.condiciones.devolucion = { tipo: 'desconocida' };
  const vale = (n: number) => Number.isInteger(n) && n > 0 && n <= 600;
  if (x.condiciones.garantiaMeses !== null && !vale(x.condiciones.garantiaMeses)) x.condiciones.garantiaMeses = null;
  for (const p of x.productos) if (p.comercial && !vale(p.comercial.meses)) p.comercial = null;
  return (
    <section class="resumen" aria-live="polite">
      <h2>Plazos</h2>
      {x.productos.map((p) => {
        const s = situacion(x, p, hoy);
        return (
          <div key={p.id}>
            {x.productos.length > 1 && <b>{p.nombre || 'Sin nombre'}</b>}
            <p>Devolución: {s.devolucion.fecha ? textoFecha(s.devolucion.fecha) : 'sin fecha'}<span class="gris">{s.devolucion.aplicada?.detalle ?? s.devolucion.notas[0]}</span></p>
            <p>Garantía: {s.garantia.fecha ? textoFecha(s.garantia.fecha) : 'sin fecha'}<span class="gris">{s.garantia.aplicada?.detalle ?? s.garantia.notas[0]}</span></p>
            {[...s.devolucion.discrepancias, ...s.garantia.discrepancias].map((t) => <p class="discrepancia" key={t}>{t}</p>)}
          </div>
        );
      })}
    </section>
  );
}
