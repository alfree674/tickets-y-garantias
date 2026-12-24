# Estado del proyecto

Leer esto y el código antes de empezar cada fase. Actualizarlo al terminar.

| Fase | Estado |
| --- | --- |
| 1. Diseño | Hecha. Elegida la versión A, «Catálogo» |
| 2. Base | Hecha el 23 dic 2026. Pendiente de que el dueño la pruebe en su móvil |
| 3. Google Drive | Programada el 23 dic 2026 y probada contra un Drive simulado. **Falta probarla con Google de verdad**: el dueño tiene que crear el acceso con [esta guía](docs/google-cloud.md) |
| 4. Lectura de tickets | Hecha el 23 dic 2026 con tickets inventados. **Falta probarla con tickets de verdad** |
| 5. Calendario y vigilancia de la ley | Hecha el 24 dic 2026. **Falta probar el calendario en un móvil real** |
| 6. Reclamaciones, reparaciones y extras | Siguiente |

## Qué hace ahora

- Añadir, editar y borrar compras a mano. Un ticket puede tener varios productos.
- Ticket por compra; foto, garantía, montaje y uso por producto. Fotos o PDF, varias páginas.
- Calcula devolución y garantía, enseña de dónde sale cada fecha, avisa si la tienda ofrece menos que la ley y deja corregir la fecha.
- Condiciones de la tienda con texto, capturas y día en que se copiaron.
- Pantalla principal por urgencia, con buscador y filtros.
- Marcar como en reparación, devuelto o vendido.
- Funciona sin conexión, se puede instalar y avisa cuando hay versión nueva.
- Lee el ticket desde la foto o el PDF: tienda, fecha, productos, precios, número de serie y plazo de devolución si lo pone. Enseña lo leído y solo usa lo que se marque.
- Guarda en Google Drive: sube solo, funciona sin conexión y sube después, y deja elegir versión si una compra cambió en dos dispositivos. Apagado hasta poner el identificador en `src/configuracion.json`.
- Exportar e importar una copia completa en ZIP.
- Lleva los vencimientos al calendario: un `.ics` por producto o con todo, y un enlace a Google Calendar.
- Cada mes, GitHub Actions compara la ley con el último texto revisado y abre una incidencia si cambia o si no puede comprobarlo. La app enseña la fecha y avisa si hay cambios o pasan 6 meses.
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
- **Dos ventanas:** cada compra lleva un número (`rev`). Si cambió en otro sitio, no se pisa y se avisa.

### Google Drive

- **Se entra yendo a Google y volviendo, en la misma ventana.** Google recomienda para esto su librería con ventana emergente o un servidor. Las emergentes suelen fallar con la app instalada en el móvil, y no hay servidor ni se puede guardar una clave secreta en una app pública. Todo eso está en `google.ts`, por si hay que cambiarlo. La respuesta se comprueba y el permiso se quita de la dirección al momento.
- **El permiso dura una hora.** Al abrir la app en la pantalla principal se renueva solo, después de comprobar que hay conexión. Si Google pide algo, sale un botón y no se insiste.
- **Un JSON por compra,** no uno para todo. Así dos dispositivos solo chocan si cambian la misma compra.
- **Drive no documenta una escritura condicional en su API actual.** Se mira la marca justo antes de escribir. Queda un hueco de menos de un segundo si dos dispositivos guardan la misma compra a la vez; Drive conserva un tiempo la versión anterior del archivo.
- **Los ids se piden antes de subir,** para que repetir una subida cortada no duplique nada.
- **Una foto se quita del dispositivo solo si Drive devuelve la misma huella SHA-256** y la compra ya está subida.
- **Se sube también una miniatura** dentro del JSON, para ver la lista sin conexión y sin descargar las fotos.
- **Si se borra aquí y se cambió en otro sitio, gana el cambio.** Al revés, se pregunta.
- **Lo que se tira a mano en Drive vuelve.** Para borrar una compra hay que hacerlo en la app.
- **Las compras de prueba nunca se suben ni entran en la copia.**
- **Desconectar un dispositivo** quita de él las compras, y no deja hacerlo si queda algo sin subir.
- **Importar una copia no borra nada.** Si una compra está en los dos sitios con datos distintos, pregunta.
- **La app solo puede conectarse a sí misma y a la API de Google** (política de seguridad en `index.html`). Desde la fase 4 permite también WebAssembly, que necesita el lector.

### Lectura de tickets

- **Se lee al pulsar un botón,** no al añadir la foto: gasta batería y la primera vez descarga hasta 6 MB.
- **El lector no va en la instalación.** Se descarga la primera vez y después funciona sin conexión.
- **Lo leído se elige antes de pasar al formulario,** y el formulario se revisa antes de guardar. Lo que ya estaba escrito no se cambia si no se marca.
- **«Online» y el plazo de devolución salen sin marcar,** porque cambian los plazos y las condiciones las pone el usuario.
- **Con más de 6 productos no se marca ninguno.** En la compra del súper casi nunca se quiere guardar todo.
- **La suma y el total comprueban la lectura.** Si no cuadran, se lee la foto otra vez de otra manera. Una coma perdida solo se corrige si así cuadra. Si sigue sin cuadrar, se avisa.
- **Los PDF con texto no pasan por el OCR,** así que son exactos. De un PDF se leen 5 páginas como mucho.
- **Las tiendas conocidas están en un archivo de datos** (`tiendas.json`), y las de compras anteriores cuentan también.

### Calendario

- **Dos citas por plazo:** el aviso previo (3 días antes en devoluciones, 30 en garantías) y el último día. El aviso previo es una cita y no solo una alarma porque hay informes de que Google Calendar ignora las alarmas de los archivos importados.
- **Enlace a Google Calendar en la ficha,** porque Google solo deja importar archivos desde un ordenador. El enlace solo admite una cita y no permite fijar la antelación.
- **Exportar todo no incluye las compras de prueba,** para no llenar el calendario de citas falsas. Desde la ficha sí se puede, para probar.
- **Las citas no se borran solas.** Un archivo no puede quitar citas de forma fiable en todos los calendarios; la app lo avisa.

### Vigilancia de la ley

- **Se compara el texto, no la fecha de actualización del BOE,** que cambia también por artículos que no importan aquí. Las notas del BOE se descartan.
- **Se vigilan tramos de la ley, no artículos sueltos** (`vigilado.json`): 92 y 93, del 102 al 108, y del 114 al 127 bis. Así se ven también los artículos nuevos.
- **Avisa cuando se publica,** aunque el cambio aún no esté en vigor.
- **Si lo que llega no tiene la forma esperada, falla.** Es peor decir que no hay cambios sin haberlo visto.
- **Dar un cambio por revisado pide el código del texto,** para no aprobar sin querer un cambio posterior.
- **El flujo guarda la fecha con un commit cada mes.** Además de publicarla, evita que GitHub apague el horario, como hace tras 60 días sin actividad en repositorios públicos.
- **La fecha va en un archivo aparte** (`public/vigilancia.json`), fuera de la instalación. Si no, cada mes la app pediría actualizarse.

## Reglas legales

Contrastadas el 23 dic 2026 con el texto consolidado del BOE (actualizado el 25 nov 2026), artículos 102 a 104, 120, 122 y el antiguo 123. Coinciden con el encargo.

Pendiente:

- **Aprobar o no** la regla de 2 años para productos nuevos comprados antes de 2022 (`garantia-nuevo-2007`). Está en el archivo, pero no se aplica: esas compras salen sin fecha de garantía legal.
- **Falta un caso:** si un vendedor va a tu casa sin que lo pidas, o te vende en una excursión, son 30 días para devolver y no 14 (art. 102.1). La app no lo distingue; se puede corregir la fecha a mano.
- **Real Decreto-ley 44/2026,** en vigor el 25 ene 2027: en los artículos vigilados cambia el 92 y el 93, solo para servicios financieros, y añade el 106 bis. No cambia ningún plazo de la app. Ya está en el texto de referencia, así que no volverá a avisar.
- **Para la fase 6:** durante el año siguiente a una reparación, la tienda responde si vuelve el mismo fallo (art. 122.3). Y desde el 25 ene 2027, por el Real Decreto-ley 44/2026, las webs deben ofrecer una función para desistir (art. 106 bis).
- **Cambio en camino.** La Directiva (UE) 2024/1799 añade 12 meses de garantía si se elige reparar. España debía incorporarla antes del 31 jul 2026 y, según la prensa consultada, no lo ha hecho. No se aplica. Ya se vigila cada mes.

## Errores conocidos y límites

- **Sin probar con Google de verdad:** entrar, renovar el permiso, y subir y bajar. Las direcciones y permisos de la API se han contrastado con su documentación, y el resto con un Drive simulado (`pruebas/drive-falso.ts`).
- **iPhone con la app instalada:** hay informes contradictorios sobre si Google deja entrar desde ahí. Si no deja, hay que usarla en Safari. En iPhone, Safari y la app instalada no comparten datos: cada uno se conecta aparte.
- **Lectura sin probar con tickets reales.** Con 32 fotos simuladas de 10 tickets inventados, algunas muy torcidas y con sombra, acertó 257 de 275 datos. Las reglas se ajustaron con esas mismas fotos, así que con tickets reales acertará menos.
- El papel arrugado, el térmico muy borrado y la letra a mano no se han probado. El lector no entiende la letra a mano.
- El lector tarda de 1 a 5 segundos en el ordenador de pruebas. En un móvil tardará más; está sin medir.
- **Calendario sin probar en móviles reales.** El archivo se ha validado con un lector de calendarios independiente (ical.js), pero no se ha importado en Google ni en Apple. En iPhone con la app instalada puede no abrirse el archivo: hay informes de fallos. El enlace a Google Calendar es la alternativa.
- **La vigilancia no ve una ley nueva** que regule garantías sin tocar esta ni figurar en el BOE como incorporación de la directiva vigilada.
- El correo de las incidencias depende de cómo tenga el dueño sus notificaciones de GitHub.
- La lectura no busca la fecha de entrega: hay que ponerla a mano.
- Mientras no se conecte Drive, si se borran los datos del navegador se pierde todo, salvo que haya una copia exportada.
- La app solo sincroniza mientras está abierta.
- Todas las páginas de `alfree674.github.io` comparten el almacenamiento del navegador. No publicar ahí nada que no sea de confianza.
- Las fotos HEIC solo se abren en navegadores que las admiten, como Safari. En los demás sale un aviso.
- Probada en Chromium con tamaño de móvil y de ordenador. Falta probarla en un iPhone y un Android reales, sobre todo la cámara y abrir PDF con la app instalada.
- La ficha no tiene aún el botón «Algo falla» del diseño: llega en la fase 6.

## Siguiente paso

1. El dueño sigue [docs/google-cloud.md](docs/google-cloud.md) y se hace la comprobación del final con compras inventadas. Hasta entonces, no guardar tickets reales.
2. Probar la lectura con varios tickets reales de tiendas distintas, sin guardarlos hasta que Drive funcione. Los que fallen, convertirlos en pruebas con datos cambiados.
3. Probar en el móvil «Añadir al calendario» desde una ficha, con una compra de prueba.
4. Fase 6: reclamaciones, reparaciones y extras.
