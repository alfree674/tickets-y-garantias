import { describe, expect, it } from 'vitest';
import { diasEntre, esFecha, hoyLocal, mesesEntre, sumarDias, sumarMeses, textoFecha } from '../src/reglas/fechas';

describe('fechas', () => {
  it('suma días cruzando año, bisiesto y cambio de hora', () => {
    expect(sumarDias('2026-12-20', 14)).toBe('2027-01-03');
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
    expect(sumarDias('2027-02-28', 1)).toBe('2027-03-01');
    expect(sumarDias('2026-03-28', 2)).toBe('2026-03-30');
    expect(sumarDias('2026-10-24', 2)).toBe('2026-10-26');
  });
  it('suma meses de fecha a fecha', () => {
    expect(sumarMeses('2026-12-15', 36)).toBe('2029-12-15');
    expect(sumarMeses('2026-12-15', 1)).toBe('2027-01-15');
    expect(sumarMeses('2026-01-15', -1)).toBe('2025-12-15');
  });
  it('usa el último día si el mes final es más corto', () => {
    expect(sumarMeses('2024-02-29', 36)).toBe('2027-02-28');
    expect(sumarMeses('2024-02-29', 48)).toBe('2028-02-29');
    expect(sumarMeses('2026-08-31', 6)).toBe('2027-02-28');
  });
  it('cuenta días y meses completos', () => {
    expect(diasEntre('2026-12-23', '2026-12-29')).toBe(6);
    expect(diasEntre('2026-12-29', '2026-12-23')).toBe(-6);
    expect(mesesEntre('2026-12-23', '2028-03-08')).toBe(14);
    expect(mesesEntre('2027-01-31', '2027-02-28')).toBe(1);
    expect(mesesEntre('2026-12-23', '2027-01-22')).toBe(0);
  });
  it('valida fechas', () => {
    expect(esFecha('2026-02-29')).toBe(false);
    expect(esFecha('2028-02-29')).toBe(true);
    expect(esFecha('29/02/2028')).toBe(false);
    expect(esFecha(null)).toBe(false);
  });
  it('toma el día local, no el de Londres', () => {
    expect(hoyLocal(new Date(2026, 11, 24, 0, 30))).toBe('2026-12-24');
  });
  it('escribe la fecha en español', () => expect(textoFecha('2027-01-02')).toBe('2 ene 2027'));
});
