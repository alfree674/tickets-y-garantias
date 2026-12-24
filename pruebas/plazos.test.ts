import { describe, expect, it } from 'vitest';
import { cuentaAtras, plazoDevolucion, plazoGarantia, REGLAS, reglasSinComprobar, situacion, sumarReparaciones } from '../src/reglas/plazos';
import { esFecha } from '../src/reglas/fechas';
import { reparacionVacia } from '../src/datos/modelo';
import { compra } from './fabrica';

const rep = (desde: string, hasta: string | null) => ({ ...reparacionVacia(desde), hasta });
const HOY = '2026-12-23';
const dev = (c: ReturnType<typeof compra>, i = 0) => plazoDevolucion(c, c.productos[i]);
const gar = (c: ReturnType<typeof compra>, i = 0, hoy = HOY) => plazoGarantia(c, c.productos[i], hoy);
const cond = (x: object) => ({ condiciones: { ...compra().condiciones, ...x } });

describe('devolución', () => {
  it('online: 14 días desde la entrega, no desde la compra', () => {
    const p = dev(compra({ canal: 'online', fecha: '2026-12-10' }, { entrega: '2026-12-15' }));
    expect(p.fecha).toBe('2026-12-29');
    expect(p.aplicada?.origen).toBe('legal');
  });
  it('online sin entregar: no inventa la fecha', () => {
    const p = dev(compra({ canal: 'online' }));
    expect(p.fecha).toBeNull();
    expect(p.notas.join()).toContain('Falta la fecha de entrega');
  });
  it('pedido en varias entregas: cuenta desde la última', () => {
    const c = compra({ canal: 'online', fecha: '2026-12-01' }, { entrega: '2026-12-05' }, { entrega: '2026-12-12' });
    expect(dev(c, 0).fecha).toBe('2026-12-26');
    expect(dev(c, 1).fecha).toBe('2026-12-26');
  });
  it('pedido a medio llegar: todavía no se puede calcular', () => {
    const c = compra({ canal: 'online' }, { entrega: '2026-12-16' }, {});
    expect(dev(c, 0).fecha).toBeNull();
    expect(dev(c, 0).notas.join()).toContain('Falta por llegar');
  });
  it('contenido digital: cuenta desde el contrato', () => {
    expect(dev(compra({ canal: 'online', fecha: '2026-12-10' }, { clase: 'digital' })).fecha).toBe('2026-12-24');
  });
  it('excepción: sin devolución legal, pero vale la de la tienda', () => {
    const p = { entrega: '2026-12-15', sinDesistimiento: 'medida' as const };
    expect(dev(compra({ canal: 'online' }, p)).fecha).toBeNull();
    expect(dev(compra({ canal: 'online', ...cond({ devolucion: { tipo: 'dias', dias: 5, desde: 'entrega' } }) }, p)).fecha).toBe('2026-12-20');
  });
  it('tienda física: solo lo que diga la tienda', () => {
    const sin = dev(compra());
    expect(sin.fecha).toBeNull();
    expect(sin.notas.join()).toContain('No has indicado la política');
    const con = dev(compra(cond({ devolucion: { tipo: 'dias', dias: 30, desde: 'compra' } })));
    expect(con.fecha).toBe('2027-01-14');
    expect(con.aplicada?.origen).toBe('tienda');
  });
  it('gana la tienda si da más que la ley', () => {
    const c = compra({ canal: 'online', ...cond({ devolucion: { tipo: 'hasta', fecha: '2027-01-15' } }) }, { entrega: '2026-12-15' });
    expect(dev(c)).toMatchObject({ fecha: '2027-01-15', aplicada: { origen: 'tienda' }, discrepancias: [] });
    expect(dev(c).opciones).toHaveLength(2);
  });
  it('si la tienda da menos, mantiene el legal y avisa', () => {
    const c = compra({ canal: 'online', ...cond({ devolucion: { tipo: 'dias', dias: 7, desde: 'entrega' } }) }, { entrega: '2026-12-15' });
    expect(dev(c)).toMatchObject({ fecha: '2026-12-29', aplicada: { origen: 'legal' } });
    expect(dev(c).discrepancias).toHaveLength(1);
  });
  it('tienda online que no admite devoluciones: vale la ley y avisa', () => {
    const c = compra({ canal: 'online', ...cond({ devolucion: { tipo: 'no' } }) }, { entrega: '2026-12-15' });
    expect(dev(c).fecha).toBe('2026-12-29');
    expect(dev(c).discrepancias).toHaveLength(1);
    expect(dev(compra(cond({ devolucion: { tipo: 'no' } }))).discrepancias).toHaveLength(0);
  });
  it('entre particulares no hay plazo legal, ni siquiera online', () => {
    expect(dev(compra({ canal: 'online', vendedor: 'particular' }, { entrega: '2026-12-15' })).fecha).toBeNull();
  });
  it('manda la fecha corregida a mano', () => {
    const p = dev(compra({ canal: 'online' }, { entrega: '2026-12-15', correcciones: { devolucion: '2026-12-20', garantia: null } }));
    expect(p).toMatchObject({ fecha: '2026-12-20', aplicada: { origen: 'corregida' } });
    expect(p.opciones[0].fecha).toBe('2026-12-29');
  });
});

describe('garantía', () => {
  it('nuevo: 3 años desde la entrega', () => {
    expect(gar(compra({ canal: 'online', fecha: '2026-12-10' }, { entrega: '2026-12-15' })).fecha).toBe('2029-12-15');
  });
  it('en tienda sin fecha de entrega usa la de compra', () => expect(gar(compra()).fecha).toBe('2029-12-15'));
  it('aplica la regla de la fecha de compra, no la de entrega', () => {
    expect(gar(compra({ fecha: '2022-01-01' })).fecha).toBe('2025-01-01');
    const antes = gar(compra({ fecha: '2021-12-31' }, { entrega: '2022-01-10' }));
    expect(antes.fecha).toBe('2024-01-10');
  });
  it('una regla sin aprobar no se aplica', () => {
    const c = compra();
    const p = plazoGarantia(c, c.productos[0], HOY, REGLAS.map((r) => ({ ...r, aprobada: false })));
    expect(p.fecha).toBeNull();
    expect(p.notas.join()).toContain('pendiente de aprobar');
  });
  it('digital: 2 años', () => expect(gar(compra({}, { clase: 'digital' })).fecha).toBe('2028-12-15'));
  it('entre particulares: ninguna, salvo garantía comercial', () => {
    expect(gar(compra({ vendedor: 'particular' }, { estado: 'segunda' })).fecha).toBeNull();
    expect(gar(compra({ vendedor: 'particular' }, { comercial: { meses: 12, quien: 'Marca' } }))).toMatchObject({ fecha: '2027-12-15', aplicada: { origen: 'comercial' } });
  });
  describe('segunda mano a un profesional', () => {
    const s = (garantiaMeses: number | null) => gar(compra(cond({ garantiaMeses }), { estado: 'segunda' }));
    it('sin pacto: 3 años, con aviso', () => {
      expect(s(null).fecha).toBe('2029-12-15');
      expect(s(null).notas.join()).toContain('salvo que pactaras menos');
    });
    it('pacto de 1 a 3 años: vale el pacto', () => {
      expect(s(12)).toMatchObject({ fecha: '2027-12-15', discrepancias: [] });
      expect(s(18)).toMatchObject({ fecha: '2028-06-15', discrepancias: [] });
    });
    it('pacto de menos de 1 año: vale 1 año y avisa', () => {
      expect(s(6).fecha).toBe('2027-12-15');
      expect(s(6).discrepancias).toHaveLength(1);
    });
    it('más de 3 años: vale lo de la tienda', () => expect(s(48).fecha).toBe('2030-12-15'));
  });
  it('nuevo con menos garantía de tienda: vale la legal y avisa', () => {
    const p = gar(compra(cond({ garantiaMeses: 24 })));
    expect(p.fecha).toBe('2029-12-15');
    expect(p.discrepancias).toHaveLength(1);
  });
  it('elige la más larga entre legal, tienda y comercial', () => {
    const p = gar(compra(cond({ garantiaMeses: 48 }), { comercial: { meses: 60, quien: 'Marca' } }));
    expect(p.fecha).toBe('2031-12-15');
    expect(p.opciones.map((o) => o.origen)).toEqual(['legal', 'tienda', 'comercial']);
  });
});

describe('reparaciones', () => {
  it('suma los días en reparación', () => {
    expect(gar(compra({}, { reparaciones: [rep('2027-01-10', '2027-01-30')] })).fecha).toBe('2030-01-04');
  });
  it('si sigue en reparación, cuenta hasta hoy', () => {
    expect(gar(compra({}, { reparaciones: [rep('2026-12-18', null)] })).fecha).toBe('2029-12-20');
  });
  it('no cuenta dos veces los días solapados', () => {
    expect(sumarReparaciones('2027-06-01', [rep('2027-01-05', '2027-01-15'), rep('2027-01-01', '2027-01-10')], HOY)).toEqual({ fecha: '2027-06-15', dias: 14 });
  });
  it('no alarga una garantía ya vencida', () => {
    expect(sumarReparaciones('2026-01-01', [rep('2026-02-01', '2026-03-01')], HOY).dias).toBe(0);
  });
  it('una reparación puede empezar dentro del plazo ya alargado', () => {
    const r = [rep('2026-12-01', '2026-12-21'), rep('2027-01-10', '2027-01-15')];
    expect(sumarReparaciones('2026-12-31', r, '2027-02-01').fecha).toBe('2027-01-25');
  });
  it('no alarga la garantía comercial', () => {
    const c = compra({ vendedor: 'particular' }, { comercial: { meses: 12, quien: '' }, reparaciones: [rep('2027-01-10', '2027-01-30')] });
    expect(gar(c).fecha).toBe('2027-12-15');
  });
});

describe('situación', () => {
  const sit = (c: ReturnType<typeof compra>, hoy = HOY) => situacion(c, c.productos[0], hoy);
  it('primero avisa de lo que antes vence', () => {
    const s = sit(compra({ canal: 'online' }, { entrega: '2026-12-15' }));
    expect(s).toMatchObject({ estado: 'pronto', proximo: { que: 'devolucion', dias: 6 } });
  });
  it('el último día todavía cuenta y al siguiente ya no', () => {
    const c = compra({ canal: 'online' }, { entrega: '2026-12-15' });
    expect(sit(c, '2026-12-29').proximo).toMatchObject({ que: 'devolucion', dias: 0 });
    expect(sit(c, '2026-12-30').proximo?.que).toBe('garantia');
  });
  it('distingue en plazo, vencida y sin plazo', () => {
    expect(sit(compra()).estado).toBe('plazo');
    expect(sit(compra({ fecha: '2023-11-20' })).estado).toBe('vencida');
    expect(sit(compra({ vendedor: 'particular' })).estado).toBe('sin');
  });
  it('30 días es pronto y 31 no', () => {
    expect(sit(compra({ fecha: '2024-01-22' })).estado).toBe('pronto');
    expect(sit(compra({ fecha: '2024-01-23' })).estado).toBe('plazo');
  });
  it('devuelto o vendido manda sobre todo; reparación, sobre el plazo', () => {
    const reps = [rep('2026-12-18', null)];
    expect(sit(compra({}, { reparaciones: reps })).estado).toBe('reparacion');
    expect(sit(compra({}, { reparaciones: reps, salida: { tipo: 'vendido', fecha: HOY } })).estado).toBe('vendido');
  });
  it('cuenta atrás en días o meses', () => {
    expect(cuentaAtras(HOY, HOY)).toBe('Hoy');
    expect(cuentaAtras(HOY, '2026-12-24')).toBe('1 día');
    expect(cuentaAtras(HOY, '2027-02-21')).toBe('60 días');
    expect(cuentaAtras(HOY, '2027-02-23')).toBe('2 meses');
    expect(cuentaAtras(HOY, '2028-03-08')).toBe('14 meses');
  });
});

describe('archivo de reglas', () => {
  it('cada regla tiene fuente oficial y fechas válidas', () => {
    for (const r of REGLAS) {
      expect(r.fuente).toMatch(/^https:\/\/www\.boe\.es\//);
      expect(esFecha(r.vigenteDesde) && esFecha(r.ultimaComprobacion)).toBe(true);
      expect(r.cantidad).toBeGreaterThan(0);
    }
    expect(new Set(REGLAS.map((r) => r.id)).size).toBe(REGLAS.length);
  });
  it('no hay dos reglas aprobadas a la vez para lo mismo', () => {
    for (const a of REGLAS) for (const b of REGLAS) {
      if (a.id === b.id || a.tipo !== b.tipo || !a.aprobada || !b.aprobada) continue;
      expect((a.vigenteHasta ?? '9999') < b.vigenteDesde || (b.vigenteHasta ?? '9999') < a.vigenteDesde).toBe(true);
    }
  });
  it('valores aprobados: cambiarlos exige su visto bueno', () => {
    const v = Object.fromEntries(REGLAS.filter((r) => r.aprobada).map((r) => [r.id, `${r.cantidad} ${r.unidad}`]));
    expect(v).toEqual({ 'garantia-nuevo-2007': '24 meses', 'garantia-nuevo-2022': '36 meses', 'garantia-segunda-mano-2022': '36 meses', 'garantia-digital-2022': '24 meses', 'desistimiento-2014': '14 dias' });
  });
  it('avisa si pasan más de 6 meses sin comprobarlas', () => {
    expect(reglasSinComprobar('2027-06-23')).toBe(false);
    expect(reglasSinComprobar('2027-06-24')).toBe(true);
  });
});
