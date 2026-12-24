# Tank Trouble · partida local

Adaptación de Tank Trouble para jugar en un mismo equipo. Incluye partidas de dos o tres jugadores y un modo contra Laika con tres dificultades. PHP sirve la página y JavaScript ejecuta el juego en Canvas 2D.

## Lanzador para Windows

Abre `TKT-L/Launcher alternativo.cmd` desde la carpeta del juego. Pulsa **Jugar** para cargar el juego en tu navegador. El servidor escucha en `127.0.0.1` y usa el puerto **2255** por defecto. Puedes guardar otro puerto u ocultar la terminal desde el lanzador. Ambas preferencias se aplican al pulsar **Jugar**. **Salir** detiene el servidor local.

Si el lanzador no encuentra PHP, puedes abrir la página oficial o instalar una copia portátil en tu perfil de Windows. La descarga automática verifica el SHA-256 publicado por PHP y elimina el ZIP al terminar. **Cancelar y volver** interrumpe el proceso y limpia los archivos temporales. Si PHP requiere el redistribuible de Visual C++, la página oficial indica cuál corresponde.

Copia la carpeta completa para usar el juego en otro equipo. El archivo CMD usa rutas relativas. El acceso directo `Tank-trouble Launcher.lnk` apunta a la instalación donde se creó. También puedes ejecutar este comando desde PowerShell en la raíz del juego.

```powershell
powershell.exe -NoProfile -STA -ExecutionPolicy RemoteSigned -File ".\TKT-L.ps1"
```

## Jugar en local

Necesitas PHP y un navegador moderno compatible con Canvas 2D y módulos JavaScript. Inicia el servidor desde la raíz del proyecto.

```sh
php -S 127.0.0.1:800
```

Abre [el juego](http://127.0.0.1:800/). Si ese puerto ya está ocupado, usa 8080 en el comando y en la dirección.

| Modo | Movimiento | Disparo |
| --- | --- | --- |
| Contra Laika | Flechas | M |
| Compañero contra Laika | E para avanzar, D para retroceder, S y F para girar | Q |
| Multijugador · Primer tanque | E para avanzar, D para retroceder, S y F para girar | Q |
| Multijugador · Segundo tanque | Flechas | M |
| Multijugador · Tercer tanque | Ratón | Clic |

El tanque azul sigue el puntero dentro de la ventana, incluidos los márgenes del tablero. En espacio libre se detiene con el puntero en el centro del círculo delantero. Si una pared lo bloquea, el puntero dirige el deslizamiento a lo largo de la pared.

Al elegir un modo, confirma con **Q**, **M** o **clic izquierdo** según tu tarjeta de controles. Contra Laika, la primera confirmación abre una ventana de tres segundos para que se unan los demás. Si confirman al menos dos personas, la casilla **Juntos contra Laika** permite jugar en equipo y compartir los puntos. Con la casilla desactivada, la partida es todos contra todos.

Contra Laika puede confirmar primero cualquiera de los tres controles, incluido el ratón con clic izquierdo. La partida arranca con quienes hayan confirmado.

Pulsa **P** o **Espacio** para abrir los ajustes, **Esc** durante la partida para volver al menú y **F3** para alternar el panel Debug. En ajustes puedes elegir las armas de las cajas, su cantidad y frecuencia, el límite de disparos normales y la sacudida de pantalla.

## Reglas locales y audio

En **Reglas locales**, puedes fijar un límite de 30 segundos a 5 minutos por ronda. Si vence mientras la ronda sigue abierta, empieza la siguiente sin sumar puntos. El cronómetro se detiene al pausar.

**Activar sonidos de eventos** viene habilitada y controla los efectos de `media/audio/eventos/`. **Usar sonidos alternativos** busca archivos del mismo nombre en `media/audio/Alternativos/`, con las variantes de eventos en `Alternativos/eventos/`. El juego usa el efecto habitual si falta su variante. Recarga el juego local o vuelve a compilar el sitio estático tras añadir archivos.

## Depuración

**F3** muestra los contornos y las maniobras que Laika ensaya. Las proyecciones azules indican avance o giro, las turquesas indican reversa y las violetas indican boost. Las grabaciones con F3 activo conservan las proyecciones disponibles. Consulta los escenarios y límites de minas en la [guía de Laika](docs/Laika.md).

## Armas

Cada tanque empieza con un cañón normal. Los siete interruptores del menú corresponden a las armas especiales que pueden aparecer en las cajas.

| Arma especial | Efecto |
| --- | --- |
| Láser | Guía y disparo que rebotan en las paredes |
| Fragmentación | Una segunda pulsación divide la esfera en fragmentos |
| Gatling | Mantén el disparo pulsado para acelerar y lanzar la ráfaga |
| Buscador | La estela indica el color del blanco. Puede perseguir al lanzador si está al menos tres celdas de ruta más cerca que cualquier rival. |
| Rayo de muerte | Carga durante 1,6 s. El haz dura 1,44 s, se curva hacia sus blancos y atraviesa paredes interiores |
| Minas | Tres cargas que se ocultan al armarse |
| Misil remoto | El tanque se detiene mientras controlas el misil con los giros o el ratón |

El ajuste **Tablero gris oscuro (experimental)** oscurece el suelo y el fondo durante la partida y las repeticiones. Las paredes conservan su tonalidad gris.

## Colisiones avanzadas entre armas

En **Opciones → Más opciones**, activa **Colisiones avanzadas entre armas**. La preferencia se guarda en el navegador. Empieza desactivada y **Restablecer** recupera el comportamiento clásico.

| Encuentro | Resultado con la opción activa |
| --- | --- |
| Dos balas de cañón | Si sus direcciones forman un ángulo de 165° a 180°, desaparecen. En un choque oblicuo cambian de rumbo y velocidad según el punto de contacto. Cada bala que pierde más del 60 % de su velocidad inicial desaparece. |
| Balas, Gatling, fragmentos y misiles | Los demás choques entre estos proyectiles destruyen ambos. Puedes interceptar un misil remoto o buscador con un disparo. |
| Granada o mina alcanzada por un proyectil o un láser | La granada y la mina armada estallan. Una mina sin armar se desactiva. |
| Láser | Elimina los proyectiles que toca y sigue avanzando. Dos láseres se anulan al cruzarse. |
| Rayo de muerte (Death Ray) | Una vez cargado, elimina proyectiles, láseres, granadas y minas sin generar fragmentos. |
| Dos o más rayos de muerte | Cada haz se detiene en el cruce con otro haz activo. El tramo bloqueado deja de hacer daño y vuelve a aparecer cuando se despeja el paso, si queda tiempo de disparo. |

Si a tu Death Ray le quedan hasta 120 ms de carga cuando el rayo rival te alcanza, el daño se aplaza hasta que salga tu haz. Durante esa espera, el rayo dibuja chispas en tu casco. Si los haces se bloquean, sus puntas se encuentran en una transición de 80 ms.

También puedes interceptar tus propios disparos. Los fragmentos de una misma explosión se ignoran entre sí.

Con esta opción activa, **Laika Experta** puede interceptar un disparo cercano, responder al atacante o usar un láser para eliminar la amenaza y alcanzar a un rival en el mismo tiro.

## Historial de partidas

Activa **Grabar las próximas partidas** en Opciones antes de empezar. Al volver al menú, la partida se guarda automáticamente. Abre **Repeticiones** para ver las últimas diez, con la más reciente primero. El visor permite pausar, saltar a un momento de la partida y reproducir a 0,25×, 0,5×, 1×, 2× o 3×. Las flechas izquierda y derecha saltan cinco segundos. Las marcas blancas señalan cambios de mapa. Las marcas de color señalan bajas y el negro identifica a Laika. Pulsa **F3** para consultar el estado grabado del tablero y los tanques, incluso en pausa.

El historial se guarda en el navegador, en la misma dirección del juego. Una partida aún abierta se guarda al volver al menú con Esc o desde Opciones. Desactivar la grabación afecta a las próximas partidas.

## Rendimiento y caché

La física avanza a 25 pasos por segundo. El dibujo interpola el movimiento y apunta a 32 imágenes por segundo en partidas sin ratón. Cuando participa el tanque azul, el juego dibuja al ritmo de refresco del navegador.

En localhost y HTTPS, un Service Worker guarda la página, JavaScript, CSS, imágenes, fuentes y sonidos. La primera visita descarga los recursos. Cuando termina de instalarse una versión nueva de la caché, la página se recarga desde el menú. Una partida activa puede continuar hasta que vuelvas al menú.

## Desarrollo y publicación

La [guía de desarrollo](docs/desarrollo.md) describe la estructura, los ajustes de física y el panel Debug. Ejecuta `node --test` con Node.js 22 para comprobar geometría y colisiones. GitHub Actions verifica la sintaxis y ejecuta esas pruebas en cada push y pull request.

Genera el sitio estático con `php build-static.php`. Netlify publica los archivos de `dist/`. La [guía de publicación](docs/publicacion-netlify.md) explica cómo subir la carpeta manualmente o publicar desde Git.

### Recursos y licencia

El repositorio todavía no incluye una licencia. Antes de hacerlo público, confirma los permisos de redistribución de los gráficos, sonidos y la tipografía de `media/` y añade los avisos de atribución que correspondan.
