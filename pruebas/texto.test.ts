import { expect, it } from 'vitest';
import { escribirPrecio, leerPrecio, pareceTarjeta } from '../src/datos/texto';

it('lee precios escritos de varias formas', () => {
  const casos: [string, number | null][] = [['149', 14900], ['39,9', 3990], ['39.90', 3990], ['1.234,56 €', 123456], ['1.234', 123400], ['1234.5', 123450], ['', null], ['abc', null], ['1,234', null], ['-5', null]];
  for (const [t, v] of casos) expect(leerPrecio(t), t).toBe(v);
});
it('escribe precios en euros', () => expect(escribirPrecio(192440).replace(/\s/g, ' ')).toBe('1.924,40 €'));
it('detecta números de tarjeta y no confunde otros', () => {
  expect(pareceTarjeta('pagado con 4111 1111 1111 1111')).toBe(true);
  expect(pareceTarjeta('4111-1111-1111-1112')).toBe(false);
  expect(pareceTarjeta('pedido 12345')).toBe(false);
});
