/** Plantillas de las cartas. Se pueden cambiar a mano antes de enviarlas. */
import type { Remitente } from '../datos/almacen';
import type { Compra, Incidencia, Motivo, Producto } from '../datos/modelo';
import { escribirPrecio } from '../datos/texto';
import { fechaLarga, type Fecha } from '../reglas/fechas';
import { cobertura, plazoRespuesta, REGLAS_RECLAMAR } from '../reglas/reclamar';

export interface Carta {
  para: string;
  asunto: string;
  texto: string;
}

const LEY = 'Real Decreto Legislativo 1/2007, la ley de consumidores';

const RAZON: Record<Motivo, string> = {
  repetido: 'ya se intentó arreglar y ha vuelto a fallar',
  negativa: 'no se ha querido o no se ha podido arreglar',
  tarda: 'pedí que lo arreglaran y no se ha hecho en un plazo razonable',
  grave: 'el fallo es tan grave que lo justifica',
};

const parrafos = (...x: (string | false | null | undefined)[]) => x.filter(Boolean).join('\n\n');

function firma(yo: Remitente): string {
  return ['Un saludo,', '', yo.nombre.trim() || '[Tu nombre y apellidos]', yo.contacto.trim() || '[Tu teléfono o correo]'].join('\n');
}

function compraEn(c: Compra, p: Producto, marca: boolean): string {
  const particular = c.vendedor === 'particular';
  const donde = marca ? ` en ${c.tienda}` : particular ? '' : c.canal === 'online' ? ' en su tienda online' : ' en su tienda';
  const precio = p.centimos === null ? '' : ` por ${escribirPrecio(p.centimos).replace(/\s/g, ' ')}`;
  return [
    `El ${fechaLarga(c.fecha)} compré${donde} este producto: ${p.nombre}${precio}.`,
    p.entrega && p.entrega !== c.fecha && `Lo recibí el ${fechaLarga(p.entrega)}.`,
    p.serie && `Número de serie: ${p.serie}.`,
  ].filter(Boolean).join(' ');
}

const frase = (t: string) => {
  const s = t.trim();
  return /[.!?…]$/.test(s) ? s : `${s}.`;
};

function adjuntos(c: Compra, p: Producto, i: Incidencia): string {
  const hay = [
    c.ticket.length && 'el ticket de compra',
    i.base === 'comercial' && p.docs.garantia.length && 'el documento de garantía',
    ['tienda', 'politica'].includes(i.base) && c.condiciones.capturas.length && 'las condiciones de la compra',
    i.base !== 'desistir' && i.archivos.length && 'fotos y documentos del problema',
  ].filter(Boolean) as string[];
  return hay.length ? `Adjunto ${hay.length > 1 ? `${hay.slice(0, -1).join(', ')} y ${hay.at(-1)}` : hay[0]}.` : '';
}

export function hacerCarta(c: Compra, p: Producto, i: Incidencia, yo: Remitente, hoy: Fecha): Carta {
  const marca = i.base === 'comercial';
  const para = marca ? p.comercial?.quien.trim() || 'la marca' : c.tienda.trim();
  const saludo = `A la atención de ${para}:`;
  const asunto = `${['desistir', 'politica'].includes(i.base) ? 'Devolución' : i.base === 'ninguna' ? 'Avería' : 'Reclamación'}: ${p.nombre}, compra del ${fechaLarga(c.fecha)}`;
  const compra = compraEn(c, p, marca);
  const carta = (...x: Parameters<typeof parrafos>): Carta => ({ para, asunto, texto: parrafos(saludo, ...x, firma(yo)) });

  // Sigue el modelo oficial del anexo I.B de la ley. No hace falta explicar el motivo.
  if (i.base === 'desistir')
    return carta(
      compra,
      `Les comunico que desisto de este contrato de compra, dentro del plazo de los artículos 102 a 104 del ${LEY}.`,
      'Díganme cómo hacer la devolución. Pido que me devuelvan todo lo pagado, incluido el envío normal de ida, con el mismo medio de pago y antes de 14 días naturales desde este aviso, como dice el artículo 107.',
      adjuntos(c, p, i),
      'Les pido que me confirmen por escrito que han recibido este aviso.',
      `Fecha: ${fechaLarga(i.enviada ?? hoy)}.`,
    );
  if (i.base === 'politica')
    return carta(compra, `Quiero devolverlo${c.vendedor === 'particular' ? ', como acordamos' : ' según sus condiciones de devolución'}. Díganme cómo hacerlo y cuándo recibiré el dinero.`, adjuntos(c, p, i));

  const problema = `Desde el ${fechaLarga(i.visto)} tiene este problema: ${frase(i.problema)}`;
  const respuesta = REGLAS_RECLAMAR.find((r) => r.tipo === 'respuesta')!;
  // El plazo para contestar es solo para empresas vendedoras, y existe desde la fecha de la regla.
  const contesten = c.vendedor === 'profesional' && !marca && (i.enviada ?? hoy) >= respuesta.vigenteDesde
    ? `Les pido una respuesta por escrito. El plazo máximo para responder a una reclamación es de ${respuesta.cantidad} días, según el artículo 21.3 del ${i.base === 'legal' || i.base === 'repetida' ? 'mismo texto' : LEY}.`
    : 'Les pido una respuesta por escrito.';
  const llano = {
    reparacion: 'Pido que lo reparen sin coste para mí.',
    sustitucion: 'Pido que lo cambien por otro igual, sin coste para mí.',
    rebaja: 'Pido que me devuelvan una parte del precio, en proporción al defecto.',
    dinero: 'Pido devolverlo y que me reembolsen lo pagado.',
  }[i.pide];

  if (i.base === 'legal' || i.base === 'repetida') {
    const { presuncion } = cobertura(c, p, i.visto, hoy);
    const cubre = i.base === 'legal'
      ? `El fallo ha aparecido dentro del plazo de garantía legal (artículo 120 del ${LEY}).`
      : `Es el mismo fallo que ya repararon en garantía. Durante el año posterior a la entrega del producto reparado siguen respondiendo de él (artículo 122.3 del ${LEY}).`;
    const origen = i.base === 'legal' && presuncion && 'Además, ha aparecido dentro del plazo en el que la ley presume que el defecto ya existía cuando me lo entregaron (artículo 121).';
    const razon = i.motivo ? `, porque ${RAZON[i.motivo]}` : '';
    const pido = {
      reparacion: 'Pido que lo reparen en un plazo razonable y sin ningún coste para mí, incluidos el transporte, la mano de obra y las piezas (artículo 118).',
      sustitucion: 'Pido que lo cambien por otro igual en un plazo razonable y sin ningún coste para mí, incluido el transporte (artículo 118).',
      rebaja: `Pido una reducción del precio proporcional al defecto${razon} (artículos 119 y 119 bis). El reembolso tiene que hacerse antes de 14 días (artículo 119 quáter).`,
      dinero: `Les comunico que resuelvo el contrato${razon} (artículos 119 y 119 ter). Pido que me devuelvan lo pagado, con el mismo medio de pago, antes de 14 días desde que reciban el producto o la prueba de que lo he devuelto (artículo 119 quáter). Los gastos de la devolución corren de su cuenta.`,
    }[i.pide];
    const digital = p.clase === 'digital';
    return carta(
      compra,
      problema,
      [cubre, origen].filter(Boolean).join(' '),
      digital && i.pide === 'reparacion' ? 'Pido que lo arreglen en un plazo razonable y sin ningún coste para mí (artículo 118).'
        : digital && i.pide === 'dinero' ? `Les comunico que resuelvo el contrato${razon} (artículos 119 y 119 ter). Pido que me devuelvan lo que corresponda, con el mismo medio de pago y antes de 14 días (artículo 119 quáter).`
        : pido,
      !digital && (i.pide === 'reparacion' || i.pide === 'sustitucion') && 'Díganme cómo y dónde entregarlo. Al dejarlo necesito un justificante con la fecha y el problema, y otro al recogerlo (artículo 123).',
      adjuntos(c, p, i),
      contesten,
    );
  }

  if (i.base === 'comercial')
    return carta(compra, problema, `Está dentro de la garantía comercial que ofrecen, de ${p.comercial?.meses ?? ''} meses. ${llano}`, 'Díganme qué pasos tengo que seguir.', adjuntos(c, p, i), contesten);
  if (i.base === 'tienda' || i.base === 'corregida')
    return carta(compra, problema, `Está dentro de la garantía que me ${c.vendedor === 'particular' ? 'dieron' : 'ofrecieron con la compra'}. ${llano}`, adjuntos(c, p, i), contesten);
  return carta(compra, problema, 'Me gustaría saber si pueden repararlo. Si tiene algún coste, díganme cuánto antes de hacer nada.', adjuntos(c, p, i));
}

/** Para cuando se pasa el plazo sin respuesta. */
export function hacerRecordatorio(c: Compra, p: Producto, i: Incidencia, yo: Remitente, hoy: Fecha): Carta {
  const { para, asunto } = hacerCarta(c, p, i, yo, hoy);
  const r = plazoRespuesta(c, i);
  return {
    para,
    asunto: `Sin respuesta. ${asunto}`,
    texto: parrafos(
      `A la atención de ${para}:`,
      `El ${fechaLarga(i.enviada ?? hoy)} les escribí sobre este producto: ${p.nombre}, comprado el ${fechaLarga(c.fecha)}. Copio el mensaje al final.`,
      r?.que === 'reembolsar' && `No he recibido el dinero. El plazo para devolverlo terminó el ${fechaLarga(r.fecha)} (artículo 107 del ${LEY}).`,
      r?.que === 'responder' && `No he recibido respuesta. El plazo para contestar terminó el ${fechaLarga(r.fecha)} (artículo 21.3 del ${LEY}).`,
      'Les pido que lo resuelvan y me contesten por escrito. Si no es así, pediré la hoja de reclamaciones y lo llevaré a los servicios de consumo.',
      firma(yo),
      `Mensaje del ${fechaLarga(i.enviada ?? hoy)}:\n\n${i.carta ?? hacerCarta(c, p, i, yo, hoy).texto}`,
    ),
  };
}
