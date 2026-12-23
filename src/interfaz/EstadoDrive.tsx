import { useApp } from './contexto';
import { cuantos } from './piezas';

/** Una línea que dice si lo que ves está a salvo en Drive, y qué hacer si no. */
export function EstadoDrive() {
  const { nube, estado: e, compras } = useApp();
  if (!e.configurado) return null;
  const porSubir = e.pendientes ? cuantos(e.pendientes, 'cambio por subir', 'cambios por subir') : '';
  const propias = compras.some((c) => !c.prueba);

  let texto = '';
  let boton: [string, () => void] | null = null;
  if (!e.cuenta) {
    if (e.fase === 'trabajando') texto = 'Conectando con Google Drive';
    else {
      texto = e.fase === 'error' ? e.mensaje : propias ? 'Tus compras solo están en este dispositivo.' : 'Conecta tu Google Drive para no perder nada.';
      boton = ['Conectar Google Drive', () => nube.conectar()];
    }
  } else if (e.fase === 'trabajando') texto = 'Sincronizando con Drive';
  else if (e.fase === 'sin-conexion') texto = porSubir ? `Sin conexión. ${porSubir}.` : 'Sin conexión.';
  else if (e.fase === 'sin-permiso') {
    texto = porSubir ? `${porSubir}. Google pide que entres otra vez.` : 'Google pide que entres otra vez.';
    boton = ['Entrar', () => nube.conectar()];
  } else if (e.fase === 'error') {
    texto = e.mensaje;
    boton = e.mensaje.includes('otra cuenta') ? ['Cambiar de cuenta', () => nube.conectar()] : ['Reintentar', () => void nube.sincronizar()];
  } else texto = porSubir ? `${porSubir}.` : e.mensaje || (e.conflictos.length ? '' : 'Guardado en Drive.');

  return (
    <div class="drive">
      <p role="status">{texto}{boton && <> <button type="button" class="enlace" onClick={boton[1]}>{boton[0]}</button></>}</p>
      {e.conflictos.map((id) => {
        const c = compras.find((x) => x.id === id);
        return c && <p key={id} class="discrepancia">«{c.productos[0].nombre}» ha cambiado aquí y en otro dispositivo. <a href={`#/conflicto/${id}`}>Elegir versión</a></p>;
      })}
    </div>
  );
}
