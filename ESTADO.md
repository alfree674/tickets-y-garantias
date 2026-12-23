# Estado del proyecto

Leer esto y el código antes de empezar cada fase. Actualizarlo al terminar.

| Fase | Estado |
| --- | --- |
| 1. Diseño | Hecha. Elegida la versión A, «Catálogo» |
| 2. Base | Hecha el 23 dic 2026. Pendiente de que el dueño la pruebe en su móvil |
| 3. Google Drive | Siguiente |
| 4. Lectura de tickets | Pendiente |
| 5. Calendario y vigilancia de la ley | Pendiente |
| 6. Reclamaciones, reparaciones y extras | Pendiente |

## Qué hace ahora

- Añadir, editar y borrar compras a mano. Un ticket puede tener varios productos.
- Ticket por compra; foto, garantía, montaje y uso por producto. Fotos o PDF, varias páginas.
- Calcula devolución y garantía, enseña de dónde sale cada fecha, avisa si la tienda ofrece menos que la ley y deja corregir la fecha.
- Condiciones de la tienda con texto, capturas y día en que se copiaron.
- Pantalla principal por urgencia, con buscador y filtros.
- Marcar como en reparación, devuelto o vendido.
- Funciona sin conexión, se puede instalar y avisa cuando hay versión nueva.
- Datos de prueba que se cargan y se borran aparte de los propios.

## Decisiones y por qué

- **Preact, Vite y TypeScript.** Poco peso, sin servidor y herramientas conocidas para poder mantenerla.
- **Fechas como texto `AAAA-MM-DD`.** Con horas y husos, un plazo puede moverse un día.
- **El último día cuenta.** Un plazo que acaba el 29 sigue activo todo el 29.
- **Los plazos no se guardan, se calculan.** Así una corrección de las reglas llega a todas las compras. Solo se guardan las fechas corregidas a mano, que mandan sobre lo demás.
- **Pedido en varias entregas:** los 14 días cuentan desde la última (art. 104). Si falta algo por llegar, no se da fecha.
- **Segunda mano:** la garantía de las condiciones de la tienda es la pactada. Si no se indica, 3 años con un aviso. Nunca menos de 1.
- **La reparación solo alarga la garantía legal,** no la de la tienda ni la comercial, porque la ley no lo dice para ellas.
- **«Vence pronto» son 30 días o menos.** El filtro «En plazo» también incluye lo que vence pronto.
- **El valor total no suma lo devuelto ni lo vendido.**
- **Fotos de documentos:** se reducen a 2200 px de lado largo, pero nunca por debajo de 1200 px de lado corto, para que se lean los tickets largos.
- **Compras a medio escribir:** se guardan solas, porque el móvil puede cerrar la app al abrir la cámara.
- **Dos ventanas:** cada compra lleva un número (`rev`). Si cambió en otro sitio, no se pisa y se avisa. La fase 3 puede usarlo para Drive.
- **Guardado provisional detrás de una interfaz** (`src/datos/almacen.ts`), para añadir Drive sin tocar las pantallas.

## Reglas legales

Contrastadas el 23 dic 2026 con el texto consolidado del BOE (actualizado el 25 nov 2026), artículos 102 a 104, 120, 122 y el antiguo 123. Coinciden con el encargo.

Pendiente:

- **Aprobar o no** la regla de 2 años para productos nuevos comprados antes de 2022 (`garantia-nuevo-2007`). Está en el archivo, pero no se aplica: esas compras salen sin fecha de garantía legal.
- **Falta un caso:** si un vendedor va a tu casa sin que lo pidas, o te vende en una excursión, son 30 días para devolver y no 14 (art. 102.1). La app no lo distingue; se puede corregir la fecha a mano.
- **Para la fase 6:** durante el año siguiente a una reparación, la tienda responde si vuelve el mismo fallo (art. 122.3). Y desde el 25 ene 2027, por el Real Decreto-ley 44/2026, las webs deben ofrecer una función para desistir (art. 106 bis).
- **Cambio en camino.** La Directiva (UE) 2024/1799 añade 12 meses de garantía si se elige reparar. España debía incorporarla antes del 31 jul 2026 y, según la prensa consultada, no lo ha hecho. No se aplica. Vigilarlo en la fase 5.

## Errores conocidos y límites

- Si se borran los datos del navegador, se pierde todo. No hay copia hasta la fase 3.
- Las fotos HEIC solo se abren en navegadores que las admiten, como Safari. En los demás sale un aviso.
- Probada en Chromium con tamaño de móvil y de ordenador. Falta probarla en un iPhone y un Android reales, sobre todo la cámara y abrir PDF con la app instalada.
- La ficha no tiene aún el botón «Algo falla» del diseño: llega en la fase 6.

## Siguiente paso: fase 3

- Conectar Google Drive con permiso `drive.file`. El dueño tiene que crear las credenciales en Google Cloud.
- Exportar e importar una copia completa.
- Al borrar una compra no queda rastro local. Para sincronizar habrá que anotar los borrados.
- Decidir qué pasa con las compras de prueba (`prueba: true`): no deberían subirse.
