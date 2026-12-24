# Publicar Tank Trouble en Netlify

PHP 8.3 genera los archivos durante la compilación. El sitio publicado funciona con HTML, CSS y JavaScript.

## Desde Git

Vincula el repositorio con Netlify y usa como directorio base la raíz del juego. `netlify.toml` ejecuta `php build-static.php` y publica `dist/`. Incluye los módulos de `src/`, las hojas de `src-css/` y los recursos autorizados de `media/`. La compilación usa los archivos del repositorio.

## Subida manual

1. Ejecuta `php build-static.php` desde la raíz. Si la carpeta de salida ya tiene archivos, elige una carpeta vacía con `php build-static.php dist-nueva`.
2. En Netlify, selecciona **Add new project → Deploy manually** y arrastra la carpeta generada. `index.html` debe quedar en el primer nivel.
3. Abre la URL HTTPS, inicia una partida y comprueba que el menú, los estilos y el audio carguen. Para comprobar la caché, espera a que el Service Worker se active y recarga sin conexión.

Para probar la compilación en local, sirve la carpeta generada con `php -S 127.0.0.1:8080 -t dist` y abre [el sitio de prueba](http://127.0.0.1:8080/).

## Recursos y repeticiones

El sitio generado incluye la página, el Service Worker, los módulos, las hojas de estilo y los recursos. Las listas de audio reflejan los MP3 presentes al compilar. Vuelve a compilar y publicar después de añadir archivos.

El historial de localhost queda en ese origen. El dominio de Netlify guarda sus propios ajustes y repeticiones en el navegador. Las partidas son locales.

Confirma el permiso de redistribución de los recursos de `media/` antes de hacer público el sitio.
