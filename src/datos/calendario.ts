/** Pasa los vencimientos a un archivo .ics (RFC 5545) o a un enlace de Google Calendar. */
import type { Compra } from './modelo';
import { sumarDias, textoFecha, type Fecha } from '../reglas/fechas';
import { cantidadTexto, situacion } from '../reglas/plazos';

export interface Vencimiento {
  /** Siempre el mismo para el mismo plazo: al importar otra vez, el calendario puede cambiarlo en lugar de repetirlo. */
  uid: string;
  rev: number;
  que: 'devolucion' | 'garantia';
  producto: string;
  fecha: Fecha;
  detalle: string;
}

/** Con cuántos días de antelación se avisa. */
export const ANTELACION = { devolucion: 3, garantia: 30 };

/** Lo que todavía no ha vencido, por fecha. Lo devuelto y lo vendido no cuenta. */
export function vencimientos(compras: Compra[], hoy: Fecha, productoId?: string): Vencimiento[] {
  const lista: Vencimiento[] = [];
  for (const c of compras) for (const p of c.productos) {
    if (p.salida || (productoId && p.id !== productoId)) continue;
    const s = situacion(c, p, hoy);
    for (const que of ['devolucion', 'garantia'] as const) {
      const { fecha, aplicada } = s[que];
      if (!fecha || fecha < hoy) continue;
      const pausa = que === 'garantia' && s.estado === 'reparacion' && aplicada?.origen === 'legal';
      lista.push({
        uid: `${p.id}-${que}`,
        rev: c.rev,
        que,
        producto: p.nombre,
        fecha,
        detalle: [
          `Comprado en ${c.tienda} el ${textoFecha(c.fecha)}.`,
          `${aplicada!.detalle}.`,
          pausa && 'Está en reparación: la fecha se alargará. Vuelve a añadirla cuando te lo devuelvan.',
          'Fecha orientativa.',
        ].filter(Boolean).join('\n'),
      });
    }
  }
  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

const titulo = (v: Vencimiento) => `${v.que === 'devolucion' ? 'Último día para devolver' : 'Último día de garantía'}: ${v.producto}`;

const compacta = (f: Fecha) => f.replace(/-/g, '');

const texto = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

/** Parte los renglones a 75 bytes, sin cortar una letra con tilde por la mitad. */
function renglon(s: string): string {
  const partes: string[] = [];
  let parte = '';
  let bytes = 0;
  for (const letra of s) {
    const n = new TextEncoder().encode(letra).length;
    if (bytes + n > 75) {
      partes.push(parte);
      parte = ' ';
      bytes = 1;
    }
    parte += letra;
    bytes += n;
  }
  return [...partes, parte].join('\r\n');
}

export function hacerIcs(lista: Vencimiento[], hoy: Fecha, ahora = new Date()): string {
  const sello = ahora.toISOString().replace(/[-:]|\.\d+/g, '');
  const evento = (uid: string, v: Vencimiento, dia: Fecha, resumen: string) => [
    'BEGIN:VEVENT',
    `UID:${uid}@archivo-compras`,
    `DTSTAMP:${sello}`,
    `SEQUENCE:${v.rev}`,
    `DTSTART;VALUE=DATE:${compacta(dia)}`,
    `DTEND;VALUE=DATE:${compacta(sumarDias(dia, 1))}`,
    `SUMMARY:${texto(resumen)}`,
    `DESCRIPTION:${texto(v.detalle)}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${texto(resumen)}`,
    // A las 9 de la mañana de ese día.
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
  ];
  const eventos = lista.flatMap((v) => {
    // El aviso previo es otra cita, y no solo una alarma, porque Google Calendar
    // puede ignorar las alarmas de un archivo importado.
    const dias = ANTELACION[v.que];
    const previo = sumarDias(v.fecha, -dias);
    const quedan = `Quedan ${cantidadTexto(dias, 'dias')} ${v.que === 'devolucion' ? 'para devolver' : 'de garantía'}: ${v.producto}`;
    return [...(previo > hoy ? evento(`${v.uid}-antes`, v, previo, quedan) : []), ...evento(v.uid, v, v.fecha, titulo(v))];
  });
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Archivo de compras y garantias//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...eventos,
    'END:VCALENDAR',
    '',
  ].map(renglon).join('\r\n');
}

/** Abre Google Calendar con la cita rellena. Google no deja importar un .ics desde el móvil. */
export function enlaceGoogle(v: Vencimiento): string {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: titulo(v), dates: `${compacta(v.fecha)}/${compacta(sumarDias(v.fecha, 1))}`, details: v.detalle });
  return `https://calendar.google.com/calendar/render?${q}`;
}
