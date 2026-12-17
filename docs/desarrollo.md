# Desarrollo

El juego ejecuta toda la partida en el navegador. PHP entrega el HTML, los controles de la interfaz y la tabla de fotogramas de las armas. Node.js solo se usa para verificar el código durante el desarrollo.

## Estructura

| Archivo | Responsabilidad |
| --- | --- |
| `index.php` | Menú, opciones y fotogramas por arma |
| `game.js` | Entrada, rondas, controles, IA, armas y Canvas 2D |
| `src/geometry.mjs` | Ángulos, distancias y vectores |
| `src/collision.mjs` | Índice de muros, contacto del tanque y barrido de fragmentos |
| `src/debug.mjs` | Muestreo de rendimiento y estado de los tanques |
| `style.css` | Diseño y animaciones de los menús |
| `cache-worker.php` | Manifiesto de recursos y renovación de la caché del navegador |
| `register-cache.js` | Registro del Service Worker y recarga al volver al menú |
| `tests/collision.test.mjs` | Pruebas sin navegador de la geometría y los contactos |

## Cómo seguir una partida en el código

1. `setupRound()` genera la cuadrícula y `buildBoard()` la convierte en rectángulos, una máscara para proyectiles y un trazado de dibujo. Las tres representaciones comparten sus paredes.
2. `stepSimulation()` avanza 40 ms. `driveTank()` lee los controles, mueve el tanque y dispara. En esta misma función de simulación se actualizan cajas, proyectiles, minas y rayos.
3. `render()` interpola posiciones entre pasos. El bucle apunta a 32 dibujos por segundo para uno o dos jugadores y usa el refresco del navegador en el modo de tres. El dibujo conserva las coordenadas físicas al cambiar el tamaño del lienzo.

Los ángulos del tanque están en grados. Cero apunta arriba y 90° a la derecha. `worldScale()` adapta velocidades y distancias a partir de una celda de referencia de 50 px.

## Panel Debug

Activa **Debug** en ajustes o pulsa **F3**. El panel se sitúa al lado del lienzo en pantallas anchas y debajo en pantallas estrechas. Indica FPS del bucle, dibujos por segundo, tiempo de simulación y dibujo, memoria y estado de los tanques. Las coordenadas son locales al laberinto y las celdas empiezan en `0,0` en la esquina superior izquierda. La velocidad usa la distancia que realmente avanzó el tanque en el último paso.

El porcentaje de CPU corresponde al tiempo que el código del juego pasó simulando y enviando órdenes de dibujo. La RAM indica el uso estimado de memoria JavaScript cuando el navegador lo publica. La GPU muestra el nombre que WebGL exponga, sin porcentaje de utilización. El panel actualiza el texto como máximo cuatro veces por segundo. Apagarlo desactiva los muestreos y la actualización del panel.

## Dónde ajustar el comportamiento

- **Movimiento y derrape.** Busca `moveTank()`, `faceRotation()` y `tipDeflection()`. Los umbrales frontal y trasero indican cuándo conservar la orientación o apoyar la trasera. El filtro de contacto se aplica a todas las caras relevantes de una unión en T.
- **Ratón.** `mouseGuideDistance()` fija la distancia entre el tanque azul y el centro de su círculo. `mouseFollowStep()` usa la misma distancia para frenar y `slideTowardPointer()` guía el contacto junto a un muro.
- **Fragmentos.** La mina y la granada llaman a `spawnFragments()`. `fragmentFlightTicks` es el tiempo máximo en vuelo y `fragmentWallTicks` controla la breve permanencia tras el impacto. La detección comprueba el recorrido completo del paso.
- **Misiles.** Busca `updateProjectile()` y `spriteAngle()`. El buscador dibuja el ángulo de su trayectoria. El remoto tiene además una orientación controlada por el jugador.
- **Rayo de muerte.** `traceDeathRay()` calcula el recorrido cuando termina la carga. El radio mínimo limita la curvatura y `deathRayAimAssist` permite cerrarla más cuando el cañón apunta cerca del blanco. `drawDeathRay()` añade pulsos y chispas.
- **Laika.** `laika()` elige destino y maniobra. `dodgeInput()` prevé los rebotes propios y ajenos. `firingLane()` comprueba si el disparo puede alcanzar al rival.
- **Dibujo y rendimiento.** El índice de muros descarta candidatos lejanos antes de hacer las mismas pruebas de contacto. Conserva el orden de los muros. El caché del marcador y la interpolación trabajan solo con la presentación.

## Verificación

Comandos desde la raíz del proyecto.

```sh
php -l index.php
php -l cache-worker.php
node --test
php -S 127.0.0.1:800
```

Abre el juego en el navegador y prueba los tres modos, la pausa y la reanudación. Para probar un arma, desactiva las demás en el menú. Para revisar la física, reproduce maniobras en avance y reversa cerca de una cara recta, una punta y una unión en T. En el modo de tres jugadores, prueba también mover el puntero por el margen del lienzo y cambiar de dirección junto a un muro.

Para comprobar una actualización de caché, abre una versión anterior, cambia un recurso estático y recarga la página normalmente. Comprueba que la caché se renueve y que el juego se recargue cuando el menú principal esté visible.
