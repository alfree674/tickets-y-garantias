import { reglasSinComprobar } from '../reglas/plazos';
import { useApp } from './contexto';

/** Solo aparece si los plazos pueden estar anticuados. */
export function AvisoLey({ enInicio }: { enInicio?: boolean }) {
  const { hoy, vigilancia } = useApp();
  const cambios = vigilancia?.cambios ?? [];
  if (!cambios.length && !reglasSinComprobar(hoy, undefined, vigilancia?.fecha)) return null;
  return (
    <p class={`discrepancia ${enInicio ? 'ley' : ''}`}>
      {cambios.length
        ? `La ley ha cambiado y falta revisarlo: ${cambios.join(', ')}. Los plazos se siguen calculando como antes.`
        : 'Hace más de 6 meses que no se comprueban los plazos legales. Puede que la ley haya cambiado.'}{' '}
      {enInicio ? <a href="#/ajustes">Ver los plazos</a> : cambios.length > 0 && vigilancia!.incidencia && <a href={vigilancia!.incidencia} target="_blank" rel="noreferrer">Ver qué ha cambiado</a>}
    </p>
  );
}
