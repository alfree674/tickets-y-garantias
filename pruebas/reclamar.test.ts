import { describe, expect, it } from 'vitest';
import { incidenciaVacia, reparacionVacia, type Incidencia } from '../src/datos/modelo';
import { valorTotal } from '../src/datos/valor';
import { hacerCarta, hacerRecordatorio } from '../src/reclamar/carta';
import { esFecha } from '../src/reglas/fechas';
import { plazoGarantia, situacion } from '../src/reglas/plazos';
import { cobertura, estadoIncidencia, opcionesPide, pideMotivo, plazoRespuesta, REGLAS_RECLAMAR } from '../src/reglas/reclamar';
import { compra } from './fabrica';

const HOY = '2026-12-24';
const cob = (c: ReturnType<typeof compra>, visto = HOY, hoy = HOY) => cobertura(c, c.productos[0], visto, hoy);
const bases = (c: ReturnType<typeof compra>, visto = HOY, hoy = HOY) => cob(c, visto, hoy).vias.map((v) => v.base);
const cond = (x: object) => ({ condiciones: { ...compra().condiciones, ...x } });
const inc = (x: Partial<Incidencia> = {}): Incidencia => ({ ...incidenciaVacia('2026-12-20'), problema: 'No enciende', base: 'legal', ...x });
const arreglada = (desde: string, hasta: string, enGarantia = true) => ({ ...reparacionVacia(desde), hasta, enGarantia });

describe('qué cubre un fallo', () => {
  it('garantía legal hasta el último día, incluido', () => {
    const c = compra({ fecha: '2023-12-24' });
    expect(bases(c)).toEqual(['legal']);
    expect(bases(c, '2026-12-25', '2026-12-25')).toEqual([]);
    expect(cob(c, '2026-12-25', '2026-12-25').notas.join()).toContain('acabó el 24 dic 2026');
  });
  it('cuenta cuándo apareció el fallo, no cuándo se reclama', () => {
    expect(bases(compra({ fecha: '2023-01-10' }), '2026-01-05')).toEqual(['legal']);
  });
  it('a los 5 años de aparecer el fallo ya no se puede exigir', () => {
    const c = compra({ fecha: '2022-01-10' });
    expect(bases(c, '2022-02-01', '2027-02-01')).toEqual(['legal']);
    expect(bases(c, '2022-02-01', '2027-02-02')).toEqual([]);
  });
  it('compra online reciente: primero devolver sin motivos', () => {
    const c = compra({ canal: 'online' }, { entrega: '2026-12-15' });
    expect(bases(c)).toEqual(['desistir', 'legal']);
    expect(bases(c, '2026-12-20', '2026-12-30')).toEqual(['legal']);
  });
  it('si la tienda da más días que la ley, se usa su política al acabar los 14', () => {
    const c = compra({ canal: 'online', ...cond({ devolucion: { tipo: 'dias', dias: 30, desde: 'entrega' } }) }, { entrega: '2026-12-15' });
    expect(bases(c)[0]).toBe('desistir');
    expect(bases(c, '2026-12-20', '2027-01-05')[0]).toBe('politica');
  });
  it('el mismo fallo tras una reparación en garantía, durante un año', () => {
    const c = (enGarantia: boolean) => compra({ fecha: '2023-11-01' }, { reparaciones: [arreglada('2026-10-01', '2026-10-11', enGarantia)] });
    // La garantía se alarga 10 días, hasta el 11 nov 2026.
    expect(bases(c(true), '2026-11-11', HOY)).toEqual(['legal']);
    expect(bases(c(true), '2026-11-12', HOY)).toEqual(['repetida']);
    expect(bases(c(true), '2027-10-11', '2027-10-11')).toEqual(['repetida']);
    expect(bases(c(true), '2027-10-12', '2027-10-12')).toEqual([]);
    expect(bases(c(false), '2026-11-12', HOY)).toEqual([]);
  });
  it('una reparación pagada no alarga la garantía ni la pausa', () => {
    const c = compra({}, { reparaciones: [{ ...reparacionVacia('2026-12-16'), enGarantia: false }] });
    expect(plazoGarantia(c, c.productos[0], HOY).fecha).toBe('2029-12-15');
    expect(situacion(c, c.productos[0], HOY).estado).toBe('reparacion');
  });
  it('garantía comercial y de la tienda, solo cuando añaden algo', () => {
    expect(bases(compra({ fecha: '2023-06-01', ...cond({ garantiaMeses: 24 }) }, { comercial: { meses: 48, quien: 'Marca' } }))).toEqual(['comercial']);
    expect(bases(compra({ fecha: '2023-06-01', ...cond({ garantiaMeses: 60 }) }))).toEqual(['tienda']);
    expect(bases(compra(cond({ garantiaMeses: 24 })))).toEqual(['legal']);
  });
  it('entre particulares no aplica la ley de consumidores', () => {
    const c = compra({ vendedor: 'particular' }, { estado: 'segunda' });
    expect(bases(c)).toEqual([]);
    expect(cob(c).notas.join()).toContain('Código Civil');
    expect(bases(compra({ vendedor: 'particular', ...cond({ garantiaMeses: 3 }) }))).toEqual(['tienda']);
  });
  it('antes de 2022 calcula la garantía, pero no ofrece reclamar un derecho ya caducado', () => {
    const c = compra({ fecha: '2021-06-01' });
    expect(plazoGarantia(c, c.productos[0], HOY).fecha).toBe('2023-06-01');
    expect(bases(c, '2022-03-01')).toEqual([]);
    expect(cob(c, '2022-03-01').notas.join()).toContain('3 años desde la entrega');
    expect(cob(c, '2024-03-01').notas.join()).toContain('acabó el 1 jun 2023');
    expect(bases(compra({ fecha: '2021-06-01' }, { correcciones: { devolucion: null, garantia: '2027-01-01' } }))).toEqual(['corregida']);
  });
  it('una fecha corregida acorta la garantía, y si la alarga no la llama legal', () => {
    const c = (garantia: string) => compra({ fecha: '2023-06-01' }, { correcciones: { devolucion: null, garantia } });
    expect(bases(c('2025-06-01'), '2025-07-01')).toEqual([]);
    expect(bases(c('2027-06-01'), HOY)).toEqual(['corregida']);
    expect(bases(c('2027-06-01'), '2026-05-01')).toEqual(['legal']);
  });
  it('sin fecha de entrega lo dice', () => expect(cob(compra({ canal: 'online' })).notas.join()).toContain('Falta la fecha de entrega'));
  it('presunción: 2 años, 1 en digital, y lo pactado en segunda mano', () => {
    const c = (x: object, m: number | null = null) => cob(compra({ fecha: '2025-06-01', ...cond({ garantiaMeses: m }) }, x), '2026-05-01').presuncion;
    expect(c({})).toBe('2027-06-01');
    expect(c({ clase: 'digital' })).toBe('2026-06-01');
    expect(c({ estado: 'segunda' }, 12)).toBe('2026-06-01');
    expect(cob(compra({ fecha: '2024-06-01' })).presuncion).toBeNull();
    expect(c({ reparaciones: [arreglada('2025-07-01', '2025-07-11')] })).toBe('2027-06-11');
  });
});

describe('después de enviarla', () => {
  it('la tienda tiene 15 días para responder', () => {
    const c = compra();
    const i = inc({ enviada: '2026-12-20' });
    expect(plazoRespuesta(c, i)).toMatchObject({ fecha: '2027-01-04', que: 'responder' });
    expect(estadoIncidencia(c, c.productos[0], i, '2027-01-04').aviso).toBe(false);
    expect(estadoIncidencia(c, c.productos[0], i, '2027-01-05')).toMatchObject({ aviso: true });
    const contestada = { ...i, notas: [{ fecha: '2026-12-28', texto: 'Me han llamado' }] };
    expect(estadoIncidencia(c, c.productos[0], contestada, '2027-01-05').aviso).toBe(false);
  });
  it('y 14 para devolver el dinero de una compra a distancia', () => {
    expect(plazoRespuesta(compra(), inc({ base: 'desistir', enviada: '2026-12-20' }))).toMatchObject({ fecha: '2027-01-03', que: 'reembolsar' });
  });
  it('no pone plazo a particulares, a la marca, ni a lo enviado antes de esa ley', () => {
    expect(plazoRespuesta(compra({ vendedor: 'particular' }), inc({ enviada: '2026-12-20' }))).toBeNull();
    expect(plazoRespuesta(compra(), inc({ base: 'comercial', enviada: '2026-12-20' }))).toBeNull();
    expect(plazoRespuesta(compra(), inc({ enviada: '2025-12-27' }))).toBeNull();
    expect(plazoRespuesta(compra(), inc({ enviada: '2025-12-28' }))?.fecha).toBe('2026-01-12');
  });
  it('distingue sin enviar, en reparación y cerrada', () => {
    const i = inc();
    const c = compra({}, { incidencias: [i], reparaciones: [{ ...reparacionVacia('2026-12-22'), incidencia: i.id }] });
    expect(estadoIncidencia(compra(), compra().productos[0], i, HOY)).toEqual({ texto: 'Sin enviar', aviso: true });
    expect(estadoIncidencia(c, c.productos[0], i, HOY).texto).toBe('En reparación');
    expect(estadoIncidencia(c, c.productos[0], { ...i, cerrada: { fecha: HOY, resultado: 'reparado' } }, HOY).texto).toContain('Cerrada');
  });
});

describe('cartas', () => {
  const yo = { nombre: 'Nombre Inventado', contacto: 'correo@ejemplo.es' };
  const carta = (i: Partial<Incidencia>, c = compra({ ticket: ['t'] }, { nombre: 'Tostadora', centimos: 3990, serie: 'T-1' })) => hacerCarta(c, c.productos[0], inc(i), yo, HOY);
  it('reparación en garantía legal', () => {
    const { texto, asunto } = carta({});
    expect(asunto).toBe('Reclamación: Tostadora, compra del 15 de diciembre de 2026');
    for (const t of ['A la atención de Tienda:', 'Tostadora por 39,90 €', 'T-1', 'Desde el 20 de diciembre de 2026', 'No enciende.', 'artículo 120', 'artículo 121', 'artículo 118', 'Adjunto el ticket de compra.', '15 días', yo.nombre, yo.contacto]) expect(texto).toContain(t);
    expect(texto).not.toMatch(/undefined|null|false|\[Tu/);
  });
  it('el dinero lleva su motivo', () => {
    expect(carta({ pide: 'dinero', motivo: 'repetido' }).texto).toContain('resuelvo el contrato, porque ya se intentó arreglar');
    expect(pideMotivo('legal', 'dinero')).toBe(true);
    expect(pideMotivo('legal', 'reparacion')).toBe(false);
    expect(pideMotivo('comercial', 'dinero')).toBe(false);
  });
  it('devolver sin motivos no menciona el fallo', () => {
    const { texto, asunto } = carta({ base: 'desistir', pide: 'dinero' });
    expect(asunto).toMatch(/^Devolución/);
    expect(texto).toContain('desisto');
    expect(texto).not.toContain('No enciende');
  });
  it('solo cita la ley cuando se reclama con ella', () => {
    for (const base of ['comercial', 'ninguna', 'politica'] as const) expect(carta({ base }).texto).not.toMatch(/art[íi]culo/i);
    const particular = compra({ vendedor: 'particular' });
    for (const base of ['tienda', 'corregida', 'ninguna'] as const) expect(hacerCarta(particular, particular.productos[0], inc({ base }), yo, HOY).texto).not.toMatch(/art[íi]culo/i);
    expect(carta({ base: 'corregida' }).texto).not.toContain('artículo 120');
  });
  it('la garantía comercial va a quien la da', () => {
    const c = compra({}, { comercial: { meses: 48, quien: 'Marca X' } });
    expect(carta({ base: 'comercial' }, c).para).toBe('Marca X');
  });
  it('deja huecos si falta el nombre', () => {
    const c = compra();
    expect(hacerCarta(c, c.productos[0], inc(), { nombre: '', contacto: '' }, HOY).texto).toContain('[Tu nombre y apellidos]');
  });
  it('el recordatorio copia lo que se envió', () => {
    const c = compra();
    const t = hacerRecordatorio(c, c.productos[0], inc({ enviada: '2026-12-01', carta: 'Lo que envié' }), yo, HOY).texto;
    expect(t).toContain('terminó el 16 de diciembre de 2026');
    expect(t.endsWith('Lo que envié')).toBe(true);
  });
  it('en digital no se ofrece cambiarlo por otro', () => {
    expect(opcionesPide('legal', compra({}, { clase: 'digital' }).productos[0]).map(([k]) => k)).toEqual(['reparacion', 'rebaja', 'dinero']);
    expect(opcionesPide('desistir', compra().productos[0])).toHaveLength(1);
  });
});

describe('valor total', () => {
  it('no cuenta lo devuelto ni lo vendido, y dice cuántos no tienen precio', () => {
    const v = valorTotal([
      compra({}, { centimos: 1000, categoria: 'Hogar' }, { centimos: 500, categoria: 'Hogar' }, { centimos: null }),
      compra({}, { centimos: 9000, categoria: 'Ropa', salida: { tipo: 'vendido', fecha: HOY } }, { centimos: 2000, categoria: 'Ropa' }),
    ]);
    expect(v).toMatchObject({ centimos: 3500, productos: 4, sinPrecio: 1 });
    expect(v.categorias.map((x) => [x.nombre, x.centimos, x.productos])).toEqual([['Ropa', 2000, 1], ['Hogar', 1500, 2], ['Sin categoría', 0, 1]]);
    expect(v.lista.map((x) => x.centimos)).toEqual([2000, 1000, 500]);
  });
});

it('datos para reclamar: cambiarlos exige el visto bueno del dueño', () => {
  expect(Object.fromEntries(REGLAS_RECLAMAR.map((r) => [r.id, `${r.cantidad} ${r.unidad}`]))).toEqual({
    'respuesta-2025': '15 dias', 'misma-averia-2022': '12 meses', 'presuncion-2022': '24 meses', 'presuncion-digital-2022': '12 meses', 'prescripcion-2022': '60 meses', 'reembolso-desistir-2014': '14 dias',
  });
  for (const r of REGLAS_RECLAMAR) expect(esFecha(r.vigenteDesde) && esFecha(r.ultimaComprobacion) && r.fuente.startsWith('https://www.boe.es/')).toBe(true);
});
