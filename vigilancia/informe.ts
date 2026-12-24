/** Texto de la incidencia que se abre cuando cambia la ley. */
import { cantidadRegla, type ReglaVigilada } from './reglas.ts';
import type { Cambio } from './boe.ts';

/** GitHub admite 65 536 caracteres por incidencia. */
const TOPE = 50_000;

const enlaces = (t: string) => t.replace(/BOE-A-\d{4}-\d+/g, (n) => `[${n}](https://www.boe.es/buscar/doc.php?id=${n})`);

export const marca = (codigo: string) => `<!-- texto: ${codigo} -->`;

export function informe(cambios: Cambio[], codigo: string, reglas: ReglaVigilada[], norma: string, flujo: string): string {
  const tocadas = reglas.filter((r) => r.aprobada && cambios.some((c) => c.id === 'norma' || r.articulos.includes(c.id)));
  const cabeza = [
    'Ha cambiado el texto oficial que se usa para calcular los plazos. **La app no ha cambiado ninguna regla** y sigue calculando igual que antes.',
    '',
    tocadas.length
      ? `Reglas de la app que salen de lo que ha cambiado:\n\n${tocadas.map((r) => `- ${r.titulo}: ${cantidadRegla(r)}`).join('\n')}`
      : 'Ninguna regla de la app sale directamente de estos artículos, pero están cerca y conviene leerlos.',
    '',
    '## Qué ha cambiado',
    '',
  ].join('\n');
  const pie = [
    '',
    '## Qué hacer',
    '',
    `1. Lee el cambio en la [ley completa](https://www.boe.es/buscar/act.php?id=${norma}). Mira desde cuándo se aplica y si vale para compras anteriores: suele decirlo una disposición transitoria de la norma nueva.`,
    '2. Si cambia un plazo, sigue el apartado «Si cambia la ley» del README. No lo des por revisado hasta haberlo hecho.',
    `3. Si no afecta, o ya está hecho, abre [Vigilar la ley](${flujo}), pulsa **Run workflow** y escribe este código: \`${codigo}\`. Esta incidencia se cerrará sola y la app dejará de avisar.`,
    '',
    'Si la cierras sin ese paso, volverá a abrirse en la próxima comprobación.',
    '',
    marca(codigo),
  ].join('\n');
  let cuerpo = '';
  for (const c of cambios) {
    let parte = `### ${c.titulo}\n\n${enlaces(c.resumen)}\n`;
    if (c.diferencia.length) {
      const d = `\n\`\`\`diff\n${c.diferencia.join('\n').replace(/```/g, "'''")}\n\`\`\`\n`;
      parte += cabeza.length + pie.length + cuerpo.length + parte.length + d.length < TOPE ? d : '\nEl cambio es demasiado largo para ponerlo aquí: léelo en el BOE.\n';
    }
    cuerpo += `${parte}\n`;
  }
  return cabeza + cuerpo + pie;
}
