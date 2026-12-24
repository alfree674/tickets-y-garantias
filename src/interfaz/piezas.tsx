import { cloneElement, type ComponentChildren, type VNode } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { ArchivoNoValido, prepararArchivo } from '../datos/imagenes';
import type { Archivo, Compra, Producto } from '../datos/modelo';
import type { Fecha } from '../reglas/fechas';
import { cuentaAtras, type Situacion } from '../reglas/plazos';
import { useApp, useArchivo, useMini } from './contexto';

export const Mas = () => (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M11 2v18M2 11h18" /></svg>
);
export const Flecha = () => (
  <svg aria-hidden="true" width="22" height="16" viewBox="0 0 22 16" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 8H2M8.500 1.500L2 8l6.500 6.500" /></svg>
);

/** Foto del producto o, si no hay, su inicial en grande. Con `entera`, cambia la miniatura por la foto en cuanto llega. */
export function Foto({ producto, alt = '', nuevos, entera }: { producto: Producto; alt?: string; nuevos?: Map<string, Archivo>; entera?: boolean }) {
  const mini = useMini(producto.foto, nuevos);
  const { vista } = useArchivo(entera ? producto.foto : null, nuevos);
  const url = vista?.url ?? mini?.url;
  if (!producto.foto) return <span class="inicial" aria-hidden="true">{producto.nombre.trim().charAt(0).toUpperCase() || '?'}</span>;
  return url ? <img src={url} alt={alt} /> : null;
}

/** Miniatura de un documento: imagen o cartel de PDF. */
export function Hoja({ id, nuevos }: { id: string; nuevos?: Map<string, Archivo> }) {
  const f = useMini(id, nuevos);
  if (!f || (!f.url && f.tipo !== 'application/pdf')) return <span class="hoja" />;
  return f.tipo === 'application/pdf' ? <span class="hoja pdf">PDF</span> : <img class="hoja" src={f.url!} alt="" />;
}

/** Los dos trozos de la etiqueta: lo que queda y para qué. */
export function etiqueta(s: Situacion, p: Producto, c: Compra, hoy: Fecha): [string, string] {
  switch (s.estado) {
    case 'devuelto': return ['Devuelto', ''];
    case 'vendido': return ['Vendido', ''];
    case 'reparacion': return ['En reparación', ''];
    case 'vencida': return ['Garantía', 'vencida'];
    case 'sin':
      if (!p.entrega && c.canal === 'online' && c.vendedor === 'profesional') return ['Sin entregar', ''];
      return ['Sin plazo', c.vendedor === 'particular' ? 'legal' : ''];
    default: {
      const { que, fecha } = s.proximo!;
      const cuenta = cuentaAtras(hoy, fecha);
      if (cuenta === 'Hoy') return ['Último día', que === 'devolucion' ? 'para devolver' : 'de garantía'];
      return [cuenta, que === 'devolucion' ? 'para devolver' : 'de garantía'];
    }
  }
}

/** Botón que abre la cámara, la galería o los archivos. */
export function Elegir(props: {
  uso: 'documento' | 'producto';
  varios?: boolean;
  clase?: string;
  etiqueta?: string;
  alElegir(a: Archivo[]): void | Promise<void>;
  children: ComponentChildren;
}) {
  const { avisar } = useApp();
  const [ocupado, setOcupado] = useState(false);
  return (
    <label class={`elegir ${props.clase ?? ''}`} aria-busy={ocupado}>
      <input
        type="file"
        class="oculto"
        aria-label={props.etiqueta}
        multiple={props.varios}
        disabled={ocupado}
        accept={props.uso === 'documento' ? 'image/*,application/pdf' : 'image/*'}
        onChange={async (e) => {
          const campo = e.currentTarget;
          const elegidos = [...(campo.files ?? [])];
          setOcupado(true);
          const listos: Archivo[] = [];
          try {
            // De una en una: varias fotos grandes a la vez agotan la memoria del móvil.
            for (const f of elegidos) listos.push(await prepararArchivo(f, props.uso));
          } catch (err) {
            avisar(err instanceof ArchivoNoValido ? err.message : 'No se ha podido leer el archivo.');
          }
          if (listos.length) await props.alElegir(listos);
          campo.value = '';
          setOcupado(false);
        }}
      />
      {ocupado ? 'Preparando' : props.children}
    </label>
  );
}

export function Opciones<T extends string>(p: { titulo: string; nombre: string; valor: T; opciones: [T, string][]; alCambiar(v: T): void }) {
  return (
    <fieldset class="opciones">
      <legend>{p.titulo}</legend>
      <div>
        {p.opciones.map(([v, t]) => (
          <label key={v}>
            <input type="radio" class="oculto" name={p.nombre} checked={p.valor === v} onChange={() => p.alCambiar(v)} />
            <span>{t}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Campo(p: { titulo: string; ayuda?: string; /** La ayuda pide mirar algo. */ atencion?: boolean; error?: string; children: VNode<{ 'aria-describedby'?: string; 'aria-invalid'?: boolean }> }) {
  const id = useId();
  const nota = p.error ?? p.ayuda;
  return (
    <div class="campo">
      <label>
        <span class="titulo">{p.titulo}</span>
        {cloneElement(p.children, { 'aria-describedby': nota ? id : undefined, 'aria-invalid': !!p.error })}
      </label>
      {nota && <span id={id} class={p.error ? 'error' : p.atencion ? 'ayuda atencion' : 'ayuda'} role={p.error ? 'alert' : undefined}>{nota}</span>}
    </div>
  );
}

export function Dialogo(p: { titulo: string; cerrar(): void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={p.titulo} onClose={p.cerrar} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div class="cuerpo">
        <h2>{p.titulo}</h2>
        {p.children}
      </div>
    </dialog>
  );
}

export const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
