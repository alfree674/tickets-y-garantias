# Archivo de compras y garantías

App web para guardar compras con la foto del ticket. Dice hasta cuándo se puede devolver cada cosa y hasta cuándo tiene garantía, y guarda también la garantía y las instrucciones de montaje y de uso.

**Abrirla:** https://alfree674.github.io/tickets-y-garantias/

> Versión en desarrollo. Los datos se guardan solo en el navegador donde se usa. Hasta que se conecte Google Drive, úsala solo con datos inventados.

![Pantalla principal en el móvil](docs/inicio-movil.png)

## Instalarla en el móvil

- **iPhone:** abre la dirección en Safari, pulsa Compartir y «Añadir a pantalla de inicio».
- **Android:** abre la dirección en Chrome, abre el menú y pulsa «Instalar aplicación».

Funciona sin conexión después de abrirla una vez.

## Trabajar en ella

Hace falta [Node.js](https://nodejs.org) 22 o posterior.

```bash
npm install
npm run dev        # abre la app en el ordenador y se actualiza al guardar
npm test           # pruebas de fechas, reglas y guardado
npm run build      # comprueba los tipos y prepara la versión final en dist/
npm run recorrido  # recorre la app compilada en un navegador (antes: npx playwright install chromium)
```

Al subir cambios a `main`, GitHub Actions pasa las pruebas y publica la app. Si algo falla, no se publica. En GitHub, **Settings > Pages > Source** tiene que estar en **GitHub Actions**.

## Cómo está organizada

| Carpeta | Qué hay |
| --- | --- |
| `src/reglas/` | Los plazos legales (`reglas.json`) y los cálculos de fechas. No depende de nada más. |
| `src/datos/` | Qué es una compra (`modelo.ts`), cómo se guarda y cómo se comprimen las fotos. |
| `src/interfaz/` | Las pantallas y los estilos. |
| `public/demo/` | Fotos y documentos inventados para los datos de prueba. |
| `pruebas/` | Pruebas automáticas. |

Está hecha con TypeScript, [Preact](https://preactjs.com) y [Vite](https://vite.dev). Los datos se guardan en IndexedDB, la base de datos del navegador.

### Reglas legales

Están en `src/reglas/reglas.json`. Cada una lleva el plazo, la norma, la fuente oficial, desde y hasta qué fecha de compra se aplica, la última comprobación y si está aprobada. Una regla con `"aprobada": false` se ve en Ajustes, pero no se aplica.

Si cambia la ley:

1. No edites el plazo de la regla antigua: las compras anteriores la siguen necesitando. Ponle `vigenteHasta`.
2. Añade una regla nueva con otro `id`, el mismo `tipo` y su `vigenteDesde`.
3. Actualiza en `pruebas/plazos.test.ts` la prueba «valores aprobados» y añade un caso con la fecha del cambio.
4. Ejecuta `npm test`.

Si solo has comprobado que todo sigue igual, cambia `ultimaComprobacion`.

### Cambiar lo que se guarda

Los datos de quien ya usa la app tienen que sobrevivir a cada actualización. Si añades un campo, sube `VERSION` en `src/datos/almacen-local.ts` y rellénalo ahí en las compras existentes. No borres nunca almacenes ni compras en ese paso.

## Privacidad

En este repositorio no hay ni debe haber compras, fotos, datos personales ni claves. La app no envía nada a ningún servidor. Al guardar una foto se elimina la ubicación que añade el móvil. Los PDF se guardan sin cambios.

Los plazos son orientativos y no son asesoramiento legal.
