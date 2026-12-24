# Archivo de compras y garantías

App web para guardar compras con la foto del ticket. Dice hasta cuándo se puede devolver cada cosa y hasta cuándo tiene garantía, y guarda también la garantía y las instrucciones de montaje y de uso. Si algo falla, dice si está cubierto y prepara la carta para reclamar.

**Abrirla:** https://alfree674.github.io/tickets-y-garantias/

> Guarda los datos en el Google Drive de quien la usa. Para publicar tu propia copia hace falta crear un acceso en Google con [esta guía](docs/google-cloud.md).

![Pantalla principal en el móvil](docs/inicio-movil.png)

## Instalarla en el móvil

- **iPhone:** abre la dirección en Safari, pulsa Compartir y «Añadir a pantalla de inicio».
- **Android:** abre la dirección en Chrome, abre el menú y pulsa «Instalar aplicación».

Funciona sin conexión después de abrirla una vez.

## Trabajar en ella

Hace falta [Node.js](https://nodejs.org) 22.18 o posterior.

```bash
npm install
npm run dev        # abre la app en el ordenador y se actualiza al guardar
npm test           # pruebas de fechas, reglas, guardado, Drive, lectura, reclamaciones, calendario y vigilancia
npm run build      # comprueba los tipos y prepara la versión final en dist/
npm run ley        # compara la ley del BOE con el último texto revisado, sin guardar nada
npm run recorrido  # recorre la app compilada en un navegador (antes: npx playwright install chromium)
```

Al subir cambios a `main`, GitHub Actions pasa las pruebas y publica la app. Si algo falla, no se publica. En GitHub, **Settings > Pages > Source** tiene que estar en **GitHub Actions**.

## Cómo está organizada

| Carpeta | Qué hay |
| --- | --- |
| `src/reglas/` | Los plazos legales (`reglas.json`) y los cálculos de fechas. No depende de nada más. |
| `src/datos/` | Qué es una compra (`modelo.ts`), cómo se guarda y cómo se comprimen las fotos. |
| `src/lectura/` | Leer tickets: preparar la foto (`imagen.ts`), reconocer el texto (`ocr.ts`, `pdf.ts`), entenderlo (`interpretar.ts`), corregir los nombres (`corregir.ts`) y pasarlo a la compra (`aplicar.ts`). |
| `src/reclamar/` | Las plantillas de las cartas (`carta.ts`). Qué cubre un fallo se decide en `src/reglas/reclamar.ts`. |
| `src/datos/drive/` | Google Drive: entrar (`google.ts`), llamadas a la API (`api.ts`), una pasada de sincronización (`sincronizar.ts`) y cuándo hacerla (`nube.ts`). |
| `src/configuracion.json` | El identificador de cliente de Google. Es público, no es una clave. |
| `src/interfaz/` | Las pantallas y los estilos. |
| `vigilancia/` | Comprobación mensual de la ley. `vigilado.json` dice qué se mira y `referencia.json` guarda el último texto revisado. |
| `public/demo/` | Fotos y documentos inventados para los datos de prueba. |
| `pruebas/` | Pruebas automáticas. `drive-falso.ts` imita a Google Drive. |

Está hecha con TypeScript, [Preact](https://preactjs.com) y [Vite](https://vite.dev). Los datos se guardan en IndexedDB, la base de datos del navegador, y en Google Drive.

### Google Drive

En la carpeta «Archivo de compras y garantías» hay un archivo JSON por compra y las fotos y PDF sueltos, con nombres que se entienden sin la app. En el dispositivo quedan los datos y unas miniaturas; una foto se quita de él solo cuando Drive confirma que ha llegado entera.

Cada JSON lleva una marca que cambia al guardarlo. Si al ir a subir una compra la marca de Drive no es la esperada, otro dispositivo la ha cambiado: no se pisa y la app pregunta qué versión conservar. Al borrar una compra queda un JSON sin sus datos, para que los demás dispositivos también la borren.

Para probar la conexión real en tu ordenador, añade en Google Cloud el origen `http://localhost:5173` y la redirección `http://localhost:5173/`.

### Leer tickets

Se hace en el dispositivo con [Tesseract.js](https://github.com/naptha/tesseract.js) y [pdf.js](https://mozilla.github.io/pdf.js/) (licencia Apache 2.0). No se manda nada fuera. Sus archivos los sirve la propia app en `lector/`, se descargan la primera vez que se lee un ticket y quedan guardados. `lector.vite.ts` los copia de `node_modules` al compilar.

- **No reconoce una tienda:** añádela a `src/lectura/tiendas.json`. Las tiendas donde ya hay compras se reconocen solas.
- **No reconoce una marca o una palabra:** añádela a `src/lectura/vocabulario.json`, en su grupo y en singular. Si cambia una palabra que estaba bien, añade esa palabra a `corrientes`.
- **Lo que aprende de cada persona** (`src/datos/aprendido.ts`) no está en el código: se guarda en su dispositivo y en su Drive, en «Correcciones de la lectura.json». Se ve y se quita en Ajustes.
- **Entiende mal un formato:** en la app, «Ver todo el texto» enseña lo que se ha leído. Copia esos renglones a una prueba en `pruebas/lectura.test.ts`, cambiando los datos personales, y ajusta `src/lectura/interpretar.ts` hasta que pase.

### Reclamaciones

Cada fallo es una «incidencia» de su producto: qué pasa, con qué derecho se reclama, la carta enviada, las notas y las fotos. Las reparaciones van aparte, porque alargan la garantía aunque no haya reclamación.

- **Cambiar una carta:** edita `src/reclamar/carta.ts`. Solo deben citar la ley las que reclaman con ella; una prueba lo comprueba.
- **Cambiar qué cubre un fallo:** edita `src/reglas/reclamar.ts` y añade un caso en `pruebas/reclamar.test.ts`.
- La app no envía nada. Prepara el texto y los archivos, y los envía el usuario.

### Copia completa

En Ajustes se descarga un ZIP con `datos.json` y la carpeta `archivos`. Se puede importar en otro dispositivo o cuenta, y abrir sin la app.

### Reglas legales

Están en `src/reglas/reglas.json`. Cada una lleva el plazo, la norma, la fuente oficial, desde y hasta qué fecha de compra se aplica, la última comprobación y si está aprobada. Una regla con `"aprobada": false` se ve en Ajustes, pero no se aplica.

La lista `reclamar` del mismo archivo tiene los plazos que solo se usan en las reclamaciones, como los 15 días de la tienda para contestar. No mueven la fecha de devolución ni la de garantía de ninguna compra.

Si cambia la ley:

1. No edites el plazo de la regla antigua: las compras anteriores la siguen necesitando. Ponle `vigenteHasta`.
2. Añade una regla nueva con otro `id`, el mismo `tipo` y su `vigenteDesde`.
3. Actualiza en `pruebas/plazos.test.ts` la prueba «valores aprobados» y añade un caso con la fecha del cambio.
4. Ejecuta `npm test`.
5. Da el texto por revisado, como se explica abajo.

### Vigilancia de la ley

GitHub Actions ejecuta `.github/workflows/vigilar-ley.yml` el día 3 de cada mes. Descarga del BOE los artículos sobre devoluciones a distancia, garantías y respuesta a reclamaciones, y los compara con `vigilancia/referencia.json`. También mira si la ley se ha derogado y si España ha incorporado la Directiva (UE) 2024/1799. **Nunca cambia una regla.**

- **Si no hay cambios,** apunta la fecha en `public/vigilancia.json` y la app la enseña en Ajustes.
- **Si hay cambios,** abre una incidencia a tu nombre con lo que ha cambiado, y la app avisa. GitHub te manda un correo si tienes activados los avisos por correo en [tus notificaciones](https://github.com/settings/notifications).
- **Si no puede comprobarlo,** abre otra incidencia, que se cierra sola cuando vuelve a funcionar.
- **Si deja de ejecutarse,** la app avisa a los 6 meses de la última comprobación.

Para dar un cambio por revisado: en GitHub, **Actions > Vigilar la ley > Run workflow**, y escribe el código que viene en la incidencia. Si la ley ha vuelto a cambiar desde entonces, el código no vale y hay que mirar la incidencia otra vez. Con el código vacío, solo comprueba.

### Calendario

`src/datos/calendario.ts` hace el archivo `.ics`. Los días de antelación están en `ANTELACION`. Cada cita tiene un identificador fijo, para que el calendario pueda reconocerla si se importa otra vez.

### Cambiar lo que se guarda

Los datos de quien ya usa la app tienen que sobrevivir a cada actualización. Si añades un campo a una compra, añádelo también en `src/datos/leer.ts`, que lee lo que llega de Drive y de las copias y rellena lo que falte, y sube `FORMATO` en `src/datos/drive/sobre.ts` y en `src/datos/copia.ts` para que una app sin actualizar no lo pierda. Si cambias los almacenes del navegador, sube `VERSION` en `src/datos/almacen-local.ts` y completa ahí lo que ya estaba guardado. No borres nunca almacenes ni compras en ese paso.

## Privacidad

En este repositorio no hay ni debe haber compras, fotos, datos personales ni claves. La app no tiene servidor: solo habla con el Google Drive de quien la usa, con el permiso `drive.file`, que no deja ver el resto de su Drive. Al guardar una foto se elimina la ubicación que añade el móvil. Los PDF se guardan sin cambios. El nombre y el contacto para firmar las cartas se recuerdan solo en el dispositivo, pero la carta enviada se guarda con la compra y va a Drive y a la copia.

Los plazos son orientativos y no son asesoramiento legal.
