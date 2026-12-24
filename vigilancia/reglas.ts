import { readFileSync } from 'node:fs';

export interface ReglaVigilada {
  id: string;
  titulo: string;
  cantidad: number;
  unidad: 'meses' | 'dias';
  articulos: string[];
  aprobada: boolean;
}

/** Las de los plazos y las que se usan al reclamar. Estas últimas siempre se aplican. */
export function leerReglas(): ReglaVigilada[] {
  const d = JSON.parse(readFileSync(new URL('../src/reglas/reglas.json', import.meta.url), 'utf8'));
  return [...d.reglas, ...d.reclamar.map((r: object) => ({ ...r, aprobada: true }))];
}

export const cantidadRegla = (r: ReglaVigilada) => `${r.cantidad} ${r.unidad === 'dias' ? 'días' : 'meses'}`;
