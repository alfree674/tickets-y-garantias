# Conectar Google Drive

Se hace una sola vez, con tu cuenta de Google y mejor desde un ordenador. Son unos 10 minutos y no hay que poner ninguna tarjeta.

Google cambia a veces los nombres de los botones. Aquí están según su documentación de finales de 2026.

## 1. Crear el proyecto

1. Abre [Crear proyecto](https://console.cloud.google.com/projectcreate).
2. Nombre: `Archivo de compras`. Pulsa **Crear**.
3. Comprueba arriba que ese proyecto es el que está elegido.

## 2. Activar Google Drive

Abre [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) y pulsa **Habilitar**.

## 3. Presentar la app a Google

1. Abre [Google Auth Platform](https://console.cloud.google.com/auth/overview) y pulsa **Comenzar**.
2. Nombre de la app: `Archivo de compras y garantías`. Correo de asistencia: el tuyo.
3. Público: **Externo**.
4. Correo de contacto: el tuyo. Acepta la política y pulsa **Crear**.

## 4. Permiso

1. Abre [Acceso a los datos](https://console.cloud.google.com/auth/scopes) y pulsa **Agregar o quitar permisos**.
2. Marca el que termina en `/auth/drive.file` y guarda. No marques ningún otro.

## 5. Publicar

1. Abre [Público](https://console.cloud.google.com/auth/audience) y pulsa **Publicar la app**.
2. Si el botón está apagado, abre [Información de la marca](https://console.cloud.google.com/auth/branding), rellena esto, guarda y vuelve:
   - Página principal: `https://alfree674.github.io/tickets-y-garantias/`
   - Política de privacidad: `https://alfree674.github.io/tickets-y-garantias/privacidad.html`
   - Dominio autorizado: `alfree674.github.io`

Publicarla no enseña tus datos a nadie: cada persona que entra usa su propio Drive.

Si no se deja publicar, también funciona en modo de prueba. Añade tu correo en **Usuarios de prueba**, en esa misma página. Google pedirá permiso otra vez cada 7 días.

## 6. Crear el identificador

1. Abre [Clientes](https://console.cloud.google.com/auth/clients) y pulsa **Crear cliente**.
2. Tipo de aplicación: **Aplicación web**. Nombre: `Archivo`.
3. En **Orígenes autorizados de JavaScript**, añade `https://alfree674.github.io`
4. En **URIs de redireccionamiento autorizados**, añade `https://alfree674.github.io/tickets-y-garantias/`, con la barra del final.
5. Pulsa **Crear** y copia el **ID de cliente**. Termina en `.apps.googleusercontent.com`.

El ID de cliente es público y puede estar en el repositorio. El **secreto de cliente** no hace falta: no lo copies en ningún sitio.

## 7. Ponerlo en la app

Abre [`src/configuracion.json`](../src/configuracion.json), pega el ID entre las comillas de `idClienteGoogle` y guarda en `main`. En unos minutos se publica sola.

## 8. Comprobar que funciona

Hazlo con una compra inventada antes de guardar tickets de verdad.

1. Abre la app en el móvil, acepta la versión nueva si sale el aviso y pulsa **Conectar Google Drive**.
2. Añade una compra con foto y espera a que ponga «Guardado en Drive».
3. En tu Drive tiene que haber una carpeta «Archivo de compras y garantías» con la foto y un archivo `.json`.
4. Conecta también el ordenador: tiene que salir la misma compra, y la foto al abrirla.
5. Pon el móvil en modo avión, añade otra, quita el modo avión y mira si llega al ordenador.
6. Borra las dos.

## Si algo falla

| Qué sale | Qué hacer |
| --- | --- |
| `redirect_uri_mismatch` | La dirección del paso 6.4 no es idéntica. Revisa la barra final. Los cambios tardan unos minutos. |
| «Falta activar Google Drive API» | Repite el paso 2 con el proyecto correcto elegido. |
| «Acceso bloqueado» o `access_denied` | La app está en modo de prueba y falta tu correo en Usuarios de prueba. |
| `disallowed_useragent` o no vuelve a la app, en un iPhone con la app instalada | Google puede rechazar la entrada desde ahí. Usa la app en Safari. |
| Pide entrar muy a menudo | El permiso dura una hora y se renueva al abrir la app. Si no puede, sale el botón Entrar. |

No borres el proyecto de Google Cloud ni crees otro: la app dejaría de ver los archivos que creó, aunque seguirían en tu Drive.
