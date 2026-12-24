/** Compras inventadas. Las fechas se calculan desde hoy para que siempre haya algo que vence. */
import { sumarDias, sumarMeses, type Fecha } from '../reglas/fechas';
import type { Almacen } from './almacen';
import { compraVacia, incidenciaVacia, nuevoId, productoVacio, reparacionVacia, type Archivo, type Compra, type Producto, type TipoDocProducto } from './modelo';

type Datos = Partial<Omit<Producto, 'foto' | 'docs'>> & { img?: string; docs?: Partial<Record<TipoDocProducto, number>> };

export async function cargarDemo(almacen: Almacen, hoy: Fecha): Promise<void> {
  const base = import.meta.env.BASE_URL + 'demo/';
  const traer = async (nombre: string): Promise<Archivo> => {
    const r = await fetch(base + nombre);
    if (!r.ok) throw new Error('No se han podido descargar los datos de prueba.');
    return {
      id: nuevoId(),
      nombre,
      tipo: nombre.endsWith('.svg') ? 'image/svg+xml' : 'image/jpeg',
      bytes: await r.arrayBuffer(),
      creado: new Date().toISOString(),
    };
  };

  const nueva = async (c: Partial<Compra>, datos: Datos[]): Promise<[Compra, Archivo[]]> => {
    const archivos: Archivo[] = [];
    const meter = async (n: string) => {
      const a = await traer(n);
      archivos.push(a);
      return a.id;
    };
    const productos: Producto[] = [];
    for (const { img, docs, ...d } of datos) {
      const p: Producto = { ...productoVacio(), ...d };
      if (img) p.foto = await meter(`${img}.jpg`);
      for (const [tipo, n] of Object.entries(docs ?? {}) as [TipoDocProducto, number][]) {
        for (let i = 0; i < n; i++) p.docs[tipo].push(await meter(`${tipo}.svg`));
      }
      productos.push(p);
    }
    return [{ ...compraVacia(hoy), prueba: true, ...c, ticket: [await meter('ticket.svg')], productos }, archivos];
  };

  const sinSaber = compraVacia(hoy).condiciones;
  const treinta = { ...sinSaber, devolucion: { tipo: 'dias', dias: 30, desde: 'compra' } as const, texto: 'Cambios y devoluciones en 30 días con el ticket y el embalaje original.', consultadas: sumarDias(hoy, -20) };
  const casi3 = sumarMeses(sumarDias(hoy, 19), -36);
  const taladro = sumarDias(sumarMeses(hoy, -36), -33);
  const cafetera = sumarMeses(hoy, -19);

  const averia = { ...incidenciaVacia(sumarDias(hoy, -9)), problema: 'Pierde agua por debajo y no llega a calentar.', base: 'legal' as const, enviada: sumarDias(hoy, -8), carta: 'Carta de ejemplo.', notas: [{ fecha: sumarDias(hoy, -7), texto: 'Responden que la lleve a la tienda.' }] };
  const sinRespuesta = { ...incidenciaVacia(sumarDias(hoy, -21)), problema: 'El auricular izquierdo se oye muy bajo.', base: 'legal' as const, enviada: sumarDias(hoy, -20), carta: 'Carta de ejemplo.' };

  const lista = await Promise.all([
    nueva({ tienda: 'Casa Norte', canal: 'online', fecha: sumarDias(hoy, -11) }, [
      { nombre: 'Estantería metálica', img: 'estanteria', centimos: 14900, categoria: 'Muebles', entrega: sumarDias(hoy, -8), docs: { garantia: 2, montaje: 3 } },
    ]),
    nueva({ tienda: 'Luz y Cía', fecha: sumarDias(hoy, -20), condiciones: treinta }, [
      { nombre: 'Lámpara de mesa', img: 'lampara', centimos: 3990, categoria: 'Hogar', docs: { montaje: 2 } },
    ]),
    nueva({ tienda: 'Electro Sur', canal: 'online', fecha: sumarDias(casi3, -3) }, [
      { nombre: 'Auriculares', img: 'auriculares', centimos: 8900, categoria: 'Electrónica', entrega: casi3, serie: 'AU-20418', incidencias: [sinRespuesta], docs: { garantia: 1, uso: 2 } },
    ]),
    nueva({ tienda: 'Electro Sur', fecha: sumarMeses(hoy, -21), condiciones: { ...sinSaber, garantiaMeses: 24, texto: 'Garantía de 24 meses.', consultadas: sumarMeses(hoy, -21) } }, [
      { nombre: 'Lavadora 8 kg', img: 'lavadora', centimos: 42900, categoria: 'Electrodomésticos', serie: 'LV8-55120', docs: { garantia: 2, montaje: 2, uso: 1 } },
    ]),
    nueva({ tienda: 'Hogar 21', fecha: cafetera }, [
      { nombre: 'Cafetera exprés', img: 'cafetera', centimos: 21900, categoria: 'Electrodomésticos', incidencias: [averia], reparaciones: [{ ...reparacionVacia(sumarDias(hoy, -6)), incidencia: averia.id }], docs: { garantia: 2, uso: 1 } },
    ]),
    nueva({ tienda: 'Electro Sur', canal: 'online', fecha: sumarMeses(hoy, -4) }, [
      { nombre: 'Portátil 14 pulgadas', img: 'portatil', centimos: 89900, categoria: 'Electrónica', entrega: sumarDias(sumarMeses(hoy, -4), 2), comercial: { meses: 48, quien: 'la marca' }, docs: { garantia: 1, uso: 1 } },
    ]),
    nueva({ tienda: 'Particular', vendedor: 'particular', fecha: sumarDias(hoy, -75) }, [
      { nombre: 'Silla de comedor', img: 'silla', centimos: 2500, categoria: 'Muebles', estado: 'segunda' },
    ]),
    nueva({ tienda: 'Ferretería Sol', fecha: taladro }, [
      { nombre: 'Taladro sin cable', img: 'taladro', centimos: 7450, categoria: 'Herramientas', docs: { garantia: 1, uso: 1 } },
      { nombre: 'Juego de brocas', centimos: 1995, categoria: 'Herramientas' },
    ]),
  ]);
  for (const [c, archivos] of lista) await almacen.guardar(c, archivos);
}
