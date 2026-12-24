import { useEffect, useState } from 'preact/hooks';
import { archivosDe, DOCS, type Compra, type Producto, type TipoDoc } from '../datos/modelo';
import { useApp, useArchivo, useMini, volver } from './contexto';
import { Dialogo, Elegir, Flecha } from './piezas';

function Pagina({ id, n, total, quitar }: { id: string; n: number; total: number; quitar(): void }) {
  const { nube } = useApp();
  const { vista: f, fallo } = useArchivo(id);
  const mini = useMini(id);
  return (
    <figure>
      {!f ? (
        <div class="espera">
          {mini?.url && <img src={mini.url} alt={`Página ${n}, en pequeño`} />}
          <p role="status">{{ '': 'Cargando', 'sin-conexion': 'Está en Google Drive. Necesitas conexión para abrirlo.', 'sin-permiso': 'Está en Google Drive. Entra en tu cuenta para abrirlo.', perdido: 'No está ni en este dispositivo ni en Google Drive.', otro: 'No se ha podido abrir. Inténtalo más tarde.' }[fallo]}</p>
          {fallo === 'sin-permiso' && <button type="button" class="boton" onClick={() => nube.conectar()}>Entrar en Google</button>}
        </div>
      ) : f.tipo === 'application/pdf' ? <a class="abrir-pdf" href={f.url} target="_blank" rel="noreferrer">Abrir PDF<span>{f.nombre}</span></a> : <a href={f.url} target="_blank" rel="noreferrer" aria-label={`Ampliar página ${n}`}><img src={f.url} alt={`Página ${n}`} /></a>}
      <figcaption>
        <span>{n} de {total}</span>
        {f && <a href={f.url} download={f.nombre}>Descargar</a>}
        <button type="button" class="enlace" onClick={quitar}>Quitar</button>
      </figcaption>
    </figure>
  );
}

export function Documento({ compra: c, producto: p, tipo, incidencia }: { compra: Compra; producto: Producto; tipo: TipoDoc | 'fallo'; incidencia?: string }) {
  const { guardar } = useApp();
  const [quitar, setQuitar] = useState<string | null>(null);
  const listaDe = (y: Compra, x: Producto) => (tipo === 'fallo' ? x.incidencias.find((i) => i.id === incidencia)!.archivos : archivosDe(y, x, tipo));
  const ids = listaDe(c, p);
  const nombre = DOCS.find((d) => d.tipo === tipo)?.nombre ?? 'Fotos del fallo';
  useEffect(() => { document.title = `${nombre} de ${p.nombre}, Archivo`; }, []);
  const conLista = (f: (ids: string[]) => void) => {
    const copia = structuredClone(c);
    f(listaDe(copia, copia.productos.find((x) => x.id === p.id)!));
    return copia;
  };
  return (
    <main class="documento">
      <header class="cabecera">
        <button type="button" class="atras" aria-label="Volver" onClick={() => volver(`/producto/${c.id}/${p.id}`)}><Flecha /></button>
        <h1>{nombre}</h1>
        <Elegir uso="documento" varios clase="boton lleno-azul" alElegir={async (a) => { await guardar(conLista((l) => l.push(...a.map((x) => x.id))), a); }}>Añadir página</Elegir>
      </header>
      <p class="gris sub">{tipo === 'ticket' && c.productos.length > 1 ? `Ticket de ${c.tienda}, con ${c.productos.length} productos` : p.nombre}</p>
      {ids.length === 0 && <p class="sub">No hay ningún archivo.</p>}
      <div class="paginas">
        {ids.map((id, i) => <Pagina key={id} id={id} n={i + 1} total={ids.length} quitar={() => setQuitar(id)} />)}
      </div>
      {quitar && (
        <Dialogo titulo="¿Quitar este archivo?" cerrar={() => setQuitar(null)}>
          <p>Se borra de la app y no se puede recuperar.</p>
          <button type="button" class="boton" onClick={async () => { if (await guardar(conLista((l) => l.splice(l.indexOf(quitar), 1)))) setQuitar(null); }}>Quitar</button>
          <button type="button" class="enlace" onClick={() => setQuitar(null)}>Cancelar</button>
        </Dialogo>
      )}
    </main>
  );
}
