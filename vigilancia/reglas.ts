import { readFileSync } from 'node:fs';

export interface ReglaVigilada {
  id: string;
  titulo: string;
  cantidad: number;
  unidad: 'meses' | 'dias';
  articulos: string[];
  aprobada: boolean;
}

export const leerReglas = (): ReglaVigilada[] => JSON.parse(readFileSync(new URL('../src/reglas/reglas.json', import.meta.url), 'utf8')).reglas;

export const cantidadRegla = (r: ReglaVigilada) => `${r.cantidad} ${r.unidad === 'dias' ? 'días' : 'meses'}`;
