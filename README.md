# Archivo de compras y garantías

App web para guardar compras con la foto del ticket. Dice hasta cuándo se puede devolver cada cosa y hasta cuándo tiene garantía, y guarda también la garantía y las instrucciones de montaje y de uso.

**Abrirla:** https://alfree674.github.io/tickets-y-garantias/

> Versión en desarrollo. Guarda en tu Google Drive cuando se configura siguiendo [esta guía](docs/google-cloud.md). Hasta entonces los datos están solo en el navegador: úsala con datos inventados.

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
npm test           # pruebas de fechas, reglas, guardado, Drive y lectura de tickets
npm run build      # comprueba los tipos y prepara la versión final en dist/
npm run recorrido  # recorre la app compilada en un navegador (antes: npx playwright install chromium)
```

Al subir cambios a `main`, GitHub Actions pasa las pruebas y publica la app. Si algo falla, no se publica. En GitHub, **Settings > Pages > Source** tiene que estar en **GitHub Actions**.

## Cómo está organizada

| Carpeta | Qué hay |
| --- | --- |
| `src/reglas/` | Los plazos legales (`reglas.json`) y los cálculos de fechas. No depende de nada más. |
| `src/datos/` | Qué es una compra (`modelo.ts`), cómo se guarda y cómo se comprimen las fotos. |
| `src/lectura/` | Leer tickets: preparar la foto (`imagen.ts`), reconocer el texto (`ocr.ts`, `pdf.ts`), entenderlo (`interpretar.ts`) y pasarlo a la compra (`aplicar.ts`). |
| `src/datos/drive/` | Google Drive: entrar (`google.ts`), llamadas a la API (`api.ts`), una pasada de sincronización (`sincronizar.ts`) y cuándo hacerla (`nube.ts`). |
| `src/configuracion.json` | El identificador de cliente de Google. Es público, no es una clave. |
| `src/interfaz/` | Las pantallas y los estilos. |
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
- **Entiende mal un formato:** en la app, «Ver todo el texto» enseña lo que se ha leído. Copia esos renglones a una prueba en `pruebas/lectura.test.ts`, cambiando los datos personales, y ajusta `src/lectura/interpretar.ts` hasta que pase.

### Copia completa

En Ajustes se descarga un ZIP con `datos.json` y la carpeta `archivos`. Se puede importar en otro dispositivo o cuenta, y abrir sin la app.

### Reglas legales

Están en `src/reglas/reglas.json`. Cada una lleva el plazo, la norma, la fuente oficial, desde y hasta qué fecha de compra se aplica, la última comprobación y si está aprobada. Una regla con `"aprobada": false` se ve en Ajustes, pero no se aplica.

Si cambia la ley:

1. No edites el plazo de la regla antigua: las compras anteriores la siguen necesitando. Ponle `vigenteHasta`.
2. Añade una regla nueva con otro `id`, el mismo `tipo` y su `vigenteDesde`.
3. Actualiza en `pruebas/plazos.test.ts` la prueba «valores aprobados» y añade un caso con la fecha del cambio.
4. Ejecuta `npm test`.

Si solo has comprobado que todo sigue igual, cambia `ultimaComprobacion`.

### Cambiar lo que se guarda

Los datos de quien ya usa la app tienen que sobrevivir a cada actualización. Si añades un campo a una compra, añádelo también en `src/datos/leer.ts`, que lee lo que llega de Drive y de las copias y rellena lo que falte, y sube `FORMATO` en `src/datos/drive/sobre.ts` para que una app sin actualizar no lo pierda. Si cambias los almacenes del navegador, sube `VERSION` en `src/datos/almacen-local.ts`. No borres nunca almacenes ni compras en ese paso.

## Privacidad

En este repositorio no hay ni debe haber compras, fotos, datos personales ni claves. La app no tiene servidor: solo habla con el Google Drive de quien la usa, con el permiso `drive.file`, que no deja ver el resto de su Drive. Al guardar una foto se elimina la ubicación que añade el móvil. Los PDF se guardan sin cambios.

Los plazos son orientativos y no son asesoramiento legal.
