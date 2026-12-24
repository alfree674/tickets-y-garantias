import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useRegisterSW } from 'virtual:pwa-register/preact';
import type { Nube } from '../datos/drive/nube';
import type { Compra } from '../datos/modelo';
import { traerVigilancia, type Vigilancia } from '../datos/vigilancia';
import { hoyLocal } from '../reglas/fechas';
import { Ajustes } from './Ajustes';
import { Conflicto } from './Conflicto';
import { Ctx, type Contexto } from './contexto';
import { Documento } from './Documento';
import { Fallo } from './Fallo';
import { Ficha } from './Ficha';
import { Formulario } from './Formulario';
import { Inicio } from './Inicio';
import { Reclamacion } from './Reclamacion';
import { ValorTotal } from './Valor';

function useRuta(): string[] {
  const leer = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [ruta, setRuta] = useState(leer);
  useEffect(() => {
    const f = () => {
      // Marca las páginas a las que se llega navegando, para que "volver" sepa si hay a dónde.
      if (!history.state?.dentro) history.replaceState({ dentro: true }, '');
      setRuta(leer());
    };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return ruta;
}

export function App({ nube }: { nube: Nube }) {
  const { almacen } = nube;
  const [estado, setEstado] = useState(nube.estado);
  useEffect(() => {
    setEstado(nube.estado);
    return nube.oir(() => setEstado(nube.estado));
  }, [nube]);
  const ruta = useRuta();
  const [compras, setCompras] = useState<Compra[] | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [hoy, setHoy] = useState(hoyLocal);
  const [vigilancia, setVigilancia] = useState<Vigilancia | null>(null);
  const reloj = useRef(0);
  const { needRefresh: [hayVersion, setHayVersion], updateServiceWorker } = useRegisterSW();

  const recargar = useCallback(async () => {
    try {
      setCompras(await almacen.compras());
    } catch {
      setError('No se puede abrir el guardado de este navegador. Si estás en modo privado, abre la app en una ventana normal.');
    }
  }, [almacen]);

  useEffect(() => {
    void recargar();
    // Al volver a la app puede ser otro día, o haber cambios de otra ventana.
    const f = () => {
      if (document.visibilityState !== 'visible') return;
      setHoy(hoyLocal());
      void recargar();
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, [recargar]);

  useEffect(() => {
    void traerVigilancia(hoy).then((v) => v && setVigilancia(v));
  }, [hoy]);

  // La sincronización ha traído cambios.
  useEffect(() => {
    if (estado.version) void recargar();
  }, [estado.version]);

  const avisar = useCallback((t: string) => {
    setAviso(t);
    clearTimeout(reloj.current);
    reloj.current = window.setTimeout(() => setAviso(''), 6000);
  }, []);

  const ctx: Contexto = useMemo(
    () => ({
      almacen,
      nube,
      estado,
      compras: compras ?? [],
      hoy,
      vigilancia,
      recargar,
      avisar,
      async guardar(c, nuevos) {
        try {
          const g = await almacen.guardar(c, nuevos);
          await recargar();
          return g;
        } catch (e) {
          const lleno = e instanceof DOMException && e.name === 'QuotaExceededError';
          avisar(lleno ? 'No queda espacio en este dispositivo. No se ha guardado.' : e instanceof Error && e.name === 'CambiadaEnOtroSitio' ? `${e.message} Vuelve a abrirla para no pisar ese cambio.` : 'No se ha podido guardar. Inténtalo otra vez.');
          return null;
        }
      },
    }),
    [almacen, nube, estado, compras, hoy, vigilancia, recargar, avisar],
  );

  const [pagina, a, b, d, e] = ruta;
  const compra = ctx.compras.find((c) => c.id === a);
  const producto = compra?.productos.find((p) => p.id === b);

  const incidencia = producto?.incidencias.find((i) => i.id === (pagina === 'documento' ? e : d));

  const clave = ruta.join('/');
  useEffect(() => {
    if (pagina) scrollTo(0, 0);
  }, [clave]);

  let vista;
  if (error) vista = <p class="lleno">{error}</p>;
  else if (!compras) vista = null;
  else if (!pagina) vista = <Inicio />;
  else if (pagina === 'nueva') vista = <Formulario key="nueva" />;
  else if (pagina === 'ajustes') vista = <Ajustes />;
  else if (pagina === 'conflicto' && a) vista = <Conflicto key={a} id={a} />;
  else if (pagina === 'editar' && compra) vista = <Formulario key={compra.id} compra={compra} />;
  else if (pagina === 'producto' && compra && producto) vista = <Ficha key={producto.id} compra={compra} producto={producto} />;
  else if (pagina === 'valor') vista = <ValorTotal />;
  else if (pagina === 'fallo' && compra && producto && !d) vista = <Fallo key={clave} compra={compra} producto={producto} />;
  else if (pagina === 'fallo' && compra && producto && incidencia && e === 'editar') vista = <Fallo key={clave} compra={compra} producto={producto} incidencia={incidencia} />;
  else if (pagina === 'fallo' && compra && producto && incidencia) vista = <Reclamacion key={clave} compra={compra} producto={producto} incidencia={incidencia} />;
  else if (pagina === 'documento' && compra && producto && d === 'fallo' && incidencia) vista = <Documento key={clave} compra={compra} producto={producto} tipo="fallo" incidencia={incidencia.id} />;
  else if (pagina === 'documento' && compra && producto && ['ticket', 'garantia', 'montaje', 'uso'].includes(d)) vista = <Documento key={clave} compra={compra} producto={producto} tipo={d as never} />;
  else
    vista = (
      <div class="lleno">
        <p>Esto ya no está en el archivo.</p>
        <a class="boton" href="#/">Ir al inicio</a>
      </div>
    );

  return (
    <Ctx.Provider value={ctx}>
      {vista}
      <div class="avisos" role="status">
        {aviso && <p>{aviso}</p>}
        {hayVersion && (
          <p>
            Hay una versión nueva.
            <button type="button" onClick={() => updateServiceWorker(true)}>Actualizar</button>
            <button type="button" onClick={() => setHayVersion(false)}>Luego</button>
          </p>
        )}
      </div>
    </Ctx.Provider>
  );
}
