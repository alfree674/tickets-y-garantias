import { useEffect, useRef, useState } from 'preact/hooks';
import type { CopiaAbierta } from '../datos/copia';
import { SesionCaducada, SinConexion } from '../datos/drive/api';
import { useApp } from './contexto';
import { cuantos, Dialogo } from './piezas';

const tamano = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : `${(n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`);

/** Exportar e importar una copia completa. La parte del ZIP solo se carga al usarla. */
export function Copias() {
  const { almacen, compras, hoy, recargar, avisar } = useApp();
  const [ocupado, setOcupado] = useState('');
  const [lista, setLista] = useState<{ url: string; tamano: number; compras: number; faltan: number } | null>(null);
  const [abierta, setAbierta] = useState<CopiaAbierta | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (lista) URL.revokeObjectURL(lista.url); }, [lista]);
  const propias = compras.filter((c) => !c.prueba).length;

  const preparar = async () => {
    setLista(null);
    setOcupado('Preparando');
    try {
      const { exportar } = await import('../datos/copia');
      const r = await exportar(almacen, (n, t) => setOcupado(`Archivo ${n + 1} de ${t}`));
      setLista({ url: URL.createObjectURL(r.zip), tamano: r.zip.size, compras: r.compras, faltan: r.faltan });
    } catch (e) {
      avisar(e instanceof SinConexion ? 'Hace falta conexión para traer las fotos de Drive.' : e instanceof SesionCaducada ? 'Entra en Google para traer las fotos de Drive.' : 'No se ha podido hacer la copia.');
    }
    setOcupado('');
  };
  const abrir = async (f: File) => {
    setOcupado('Leyendo');
    try {
      const { abrirCopia } = await import('../datos/copia');
      setAbierta(await abrirCopia(almacen, f));
    } catch (e) {
      avisar(e instanceof Error && e.message ? e.message : 'No se ha podido abrir la copia.');
    }
    setOcupado('');
  };
  const importar = async (cambiar: boolean) => {
    const c = abierta!;
    setAbierta(null);
    setOcupado('Importando');
    try {
      const { metidas, faltan } = await c.importar(cambiar, (n, t) => setOcupado(`Compra ${n + 1} de ${t}`));
      avisar(`${cuantos(metidas, 'compra importada', 'compras importadas')}.${faltan ? ` ${cuantos(faltan, 'archivo no estaba', 'archivos no estaban')} en la copia.` : ''}`);
    } catch {
      avisar('La importación se ha cortado. Lo ya importado se conserva: puedes repetirla sin duplicar nada.');
    }
    await recargar();
    setOcupado('');
  };

  return (
    <section>
      <h2>Copia completa</h2>
      <p>Un archivo ZIP con todas tus compras, fotos y documentos. Guárdalo donde quieras: sirve aunque dejes de usar Google Drive.</p>
      {lista ? (
        <>
          <a class="boton lleno-azul" href={lista.url} download={`archivo-${hoy}.copia.zip`}>Guardar la copia ({tamano(lista.tamano)})</a>
          <p class="gris">{cuantos(lista.compras, 'compra', 'compras')}.</p>
          {lista.faltan > 0 && <p class="discrepancia">{cuantos(lista.faltan, 'archivo no se ha encontrado y no está', 'archivos no se han encontrado y no están')} en la copia.</p>}
        </>
      ) : (
        <button type="button" class="boton" disabled={!!ocupado || !propias} onClick={preparar}>{ocupado || 'Preparar una copia'}</button>
      )}{' '}
      <button type="button" class="boton" disabled={!!ocupado} onClick={() => campo.current?.click()}>Importar una copia</button>
      <input ref={campo} type="file" class="oculto" tabIndex={-1} aria-label="Archivo de la copia" accept=".zip,application/zip" onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (f) void abrir(f);
      }} />
      {abierta && (
        <Dialogo titulo="Importar una copia" cerrar={() => setAbierta(null)}>
          <p>
            {abierta.nuevas.length ? `Hay ${cuantos(abierta.nuevas.length, 'compra que no tienes', 'compras que no tienes')}.` : 'No hay compras nuevas.'}
            {abierta.iguales > 0 && ` ${cuantos(abierta.iguales, 'ya está', 'ya están')} igual.`}
            {' '}No se borra nada de lo que tienes.
          </p>
          {abierta.distintas.length > 0 && <p>{cuantos(abierta.distintas.length, 'compra está', 'compras están')} en los dos sitios con datos distintos.</p>}
          {abierta.nuevas.length > 0 && <button type="button" class="boton" onClick={() => importar(false)}>{abierta.distintas.length ? 'Importar solo las nuevas' : 'Importar'}</button>}
          {abierta.distintas.length > 0 && <button type="button" class="boton" onClick={() => importar(true)}>{abierta.nuevas.length ? 'Importar y usar los datos de la copia' : 'Usar los datos de la copia'}</button>}
          <button type="button" class="enlace" onClick={() => setAbierta(null)}>Cancelar</button>
        </Dialogo>
      )}
    </section>
  );
}
