import type { Fecha } from '../reglas/fechas';
import { esFecha } from '../reglas/fechas';
import type { Compra } from './modelo';
import { leerPrecio, pareceTarjeta } from './texto';

const TARJETA = 'Parece un número de tarjeta. Quítalo: la app no debe guardarlo.';

/** Errores por campo. Las claves de producto llevan delante su id. Vacío si todo está bien. */
export function validar(c: Compra, precios: Record<string, string>, hoy: Fecha): Record<string, string> {
  const e: Record<string, string> = {};
  if (!c.tienda.trim()) e.tienda = c.vendedor === 'particular' ? 'Pon a quién se lo compraste.' : 'Pon la tienda.';
  if (!esFecha(c.fecha)) e.fecha = 'Pon la fecha de compra.';
  else if (c.fecha > hoy) e.fecha = 'Esta fecha aún no ha llegado.';
  const d = c.condiciones.devolucion;
  if (d.tipo === 'dias' && !(Number.isInteger(d.dias) && d.dias > 0 && d.dias <= 3650)) e.devolucion = 'Pon cuántos días dan.';
  if (d.tipo === 'hasta' && !(esFecha(d.fecha) && d.fecha >= c.fecha)) e.devolucion = 'Pon una fecha igual o posterior a la compra.';
  const g = c.condiciones.garantiaMeses;
  if (g !== null && !(Number.isInteger(g) && g > 0 && g <= 600)) e.garantiaMeses = 'Pon un número de meses.';
  if (pareceTarjeta(c.condiciones.texto)) e.condiciones = TARJETA;
  for (const p of c.productos) {
    const k = (campo: string) => `${p.id}.${campo}`;
    if (!p.nombre.trim()) e[k('nombre')] = 'Pon qué has comprado.';
    if (precios[p.id]?.trim() && leerPrecio(precios[p.id]) === null) e[k('precio')] = 'Escríbelo así: 149,90';
    if (p.entrega !== null && !esFecha(p.entrega)) e[k('entrega')] = 'Esta fecha no es válida.';
    else if (p.entrega && p.entrega < c.fecha) e[k('entrega')] = 'No puede ser anterior a la compra.';
    if (p.comercial && !(Number.isInteger(p.comercial.meses) && p.comercial.meses > 0 && p.comercial.meses <= 600)) e[k('comercial')] = 'Pon un número de meses.';
    if (pareceTarjeta(p.notas)) e[k('notas')] = TARJETA;
  }
  return e;
}
