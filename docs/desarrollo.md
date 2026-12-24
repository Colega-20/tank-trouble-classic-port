# Desarrollo

En `src/laika.mjs`, `breakMineLoop` mantiene el progreso hacia una mina independientemente del contador de inmovilidad. La retirada puede usar una celda de cobertura o una secuencia de controles calculada por `fragmentEscape`. Ambas pasan por `dodgeInput` al ejecutarse.

`crowded` en `src/laika.mjs` usa el área rectangular del tablero y todas las minas en juego. `acceptsCrate` rige la persecución, la exploración y la recogida en `game.js`. `leaveCharges` elige una esquina de la celda y `driveTank` en `src/weapons.mjs` devuelve la munición en una caja con `remaining` y `droppedBy`. Solo el tanque que la soltó evita recogerla permanentemente durante la ronda. `collects` comprueba el contacto y al equipar se restaura la cantidad restante. Baby conserva su comportamiento. F3 distingue `globalMines` de los recuentos locales en grabaciones anteriores.

`weaveThroughMines` simula arcos de tres pasos, conserva las mejores poses por posición y giro y entrega órdenes verificadas a `mineRun`. `mineForPursuer` comprueba el rumbo del rival, el tiempo de armado y el movimiento de retirada. `mineShield` en `src/laika-collisions.mjs` predice el contacto con el proyectil por subpasos y conserva la maniobra elegida por la evasión. Las dos defensas respetan el cupo global.

`surviveEndMine` interviene cuando ya no quedan rivales y el casco aún toca una mina armada o hay una espoleta en marcha. Simula el contacto con el casco, la cobertura frente a la explosión y las trayectorias de los proyectiles antes de elegir una maniobra. La regla de detonación permanece en `finishMine`.

`defendPocket` tiene prioridad sobre la recuperación genérica en celdas de una sola salida bloqueada. `searchPocket` reparte la simulación entre pasos y conserva candidatos para cada borde. Usa el mismo casco que `moveTank` y el contacto de `onMine`. Una abertura lateral conectada en la celda de salida también sirve como destino. Laika simula el giro y el cruce sin tocar ninguna mina, aunque el muro opuesto impida rebasar la mina por el eje del callejón. `pocketShelter` compara posiciones alcanzables. `shotsIntoPocketMine` anticipa el choque con la mina en físicas avanzadas y `escapePocketFragments` ensaya giros y desplazamientos tras la detonación.

`src/laika-recovery.mjs` reintenta salidas con `escapePath` cuando las minas agotan los destinos de exploración. `src/laika.mjs` consulta `defendPassage` antes de la evasión normal y proporciona `fragmentCover` para comprobar una retirada si hay granada. Al modificar el guiado o los tiempos de disparo, comprueba también la predicción en `src/laika-collisions.mjs`, que sigue los siete subpasos de las colisiones avanzadas.

`createRecovery` recibe las físicas del juego y las funciones tácticas de Laika. Guarda el historial temporal de celdas y la búsqueda de maniobras en cada tanque. La simulación de giros cede el control cada dos etapas y se cancela al detectar peligro. `game.js` graba el resumen `recoveryInfo` y, cuando F3 está activo, las proyecciones disponibles y registra `thinking.mp3` por el canal de efectos habitual. `src/debug.mjs` admite partidas antiguas sin ese campo.

### Proyecciones de Laika

`src/laika-projections.mjs` recoge poses durante las simulaciones de movimiento y boost si F3 está activo. `fork` conserva el tramo común de las ramas que prueba el planificador de minas. Cada grupo selecciona hasta cuatro trayectorias, dando prioridad a movimientos distintos, y se dibuja durante 12 pasos (480 ms). `drawProjections` en `src/graphics.mjs` interpola el giro por el arco corto y dibuja las copias antes de los objetos y tanques reales. Los fotogramas con `projections` pueden reproducirlas sin ejecutar la IA.

### Audio, contornos y guiado

`index.php` enumera los MP3 de `media/audio/Alternativos/` al cargar la página. `audioTemplate` mantiene una plantilla por ruta y clona las fuentes en orden de preferencia. La clave local es `tank-trouble-alternate-audio`. Para probar el retorno al original, comprueba un archivo ausente y otro que falle al cargar. Los sonidos de eventos se resuelven por nombre en media/audio/eventos y sus variantes en media/audio/Alternativos/eventos. La preferencia tank-trouble-event-audio controla su reproducción. Laika y las repeticiones conservan los nombres lógicos, por lo que las grabaciones anteriores también usan las rutas nuevas.

`drawHitboxes` recibe `tankHull` solo con Debug activo. Dibuja las piezas de contacto del tanque, las esquinas de recogida de cajas, los radios de colisión de armas y la trayectoria física de los haces. En minas armadas el segundo círculo muestra el radio de activación. El daño de un proyectil contra un tanque sigue comprobando la transparencia del sprite.

En `steerHoming` el factor de corrección lateral al apuntar a una puerta pasa de 1,45 a 1,30. Se mantienen el vuelo inicial, el control remoto y el guiado directo.

El panel Debug colorea sus líneas por categoría. Las métricas de tiempo usan cian, memoria ámbar, GPU violeta, mapa rosa y los tanques separan nombre, orientación y posición con colores distintos. `DebugPanel.paint()` crea los elementos por línea sin cambiar el texto ni la información mostrada.

El juego ejecuta toda la partida en el navegador. PHP entrega el HTML, los controles de la interfaz y la tabla de fotogramas de las armas. Node.js solo se usa para verificar el código durante el desarrollo.

## Carteles del menú principal

En `index.php`, cada botón de modo contiene el cartel blanco, el estado verde y la placa informativa. Los PNG de `media/ui/mode-*` corresponden a los fotogramas 2 de los sprites 309, 319 y 330 y a los fotogramas 1 de 304, 314 y 325. Las placas usan el texto inglés original y su descripción accesible está en español.

En `style.css`, el puntero y el foco de teclado activan el balanceo de `.mode-art`. El primer cartel combina el cuerpo de `laika.png` con la cabeza de `menu-laika-head.png` (sprite 28, fotograma 1). El pivote de la cabeza está en el cuello. Con movimiento reducido se muestran los estados activos sin animaciones.

## Estructura

| Archivo | Responsabilidad |
| --- | --- |
| `index.php` | Menú, opciones y fotogramas por arma |
| `game.js` | Entrada, rondas, física de los tanques, cajas y simulación |
| `src/graphics.mjs` | Tamaño del lienzo, dibujo de escena, tanques, armas, HUD, tema oscuro y cachés visuales |
| `src/maze.mjs` | Generación del laberinto, celdas accesibles, rutas compartidas por Laika y misiles, muros y consultas del mapa actual |
| `src/laika-collisions.mjs` | Evaluación de intercepciones, ataque con láser y contraataque de Laika Experta con colisiones activas |
| `src/weapon-collisions.mjs` | Colisiones opcionales entre disparos, desvío de balas y bloqueo de rayos de muerte |
| `src/weapons.mjs` | Equipamiento, disparo, proyectiles, minas, láseres, rayo de muerte y uso de armas por los tanques |
| `src/controls.mjs` | Teclado y puntero, asignación de jugadores, confirmación, inicio de partida y órdenes de movimiento y disparo |
| `src/laika.mjs` | Navegación, decisiones de combate, evasión e impulso de Laika |
| `src/geometry.mjs` | Ángulos, distancias y vectores |
| `src/collision.mjs` | Índice de muros, contacto del tanque y barrido de fragmentos |
| `src/debug.mjs` | Muestreo de rendimiento y estado de los tanques |
| `src/replays.mjs` | Grabación por bloques, compresión y almacenamiento de las diez últimas partidas en IndexedDB |
| `src/replay-player.mjs` | Historial, reloj de reproducción y búsqueda por tiempo |
| `style.css` | Diseño y animaciones de los menús |
| `cache-worker.php` | Manifiesto de recursos y renovación de la caché del navegador |
| `register-cache.js` | Registro del Service Worker y recarga al volver al menú |
| `tests/collision.test.mjs` | Pruebas sin navegador de la geometría y los contactos |

## Cómo seguir una partida en el código

1. `setupRound()` pide una cuadrícula a `src/maze.mjs` y `buildBoard()` la convierte en rectángulos, una máscara para proyectiles y un trazado de dibujo. Las tres representaciones comparten sus paredes.
2. `stepSimulation()` avanza 40 ms. `src/controls.mjs` entrega las órdenes de cada tanque a `driveTank()`, que lo mueve y dispara. En esta misma función de simulación se actualizan cajas, proyectiles, minas y rayos.
3. `render()` interpola posiciones entre pasos. El bucle apunta a 32 dibujos por segundo en partidas sin ratón y usa el refresco del navegador cuando participa el tanque azul. El dibujo conserva las coordenadas físicas al cambiar el tamaño del lienzo.

Los ángulos del tanque están en grados. Cero apunta arriba y 90° a la derecha. `worldScale()` adapta velocidades y distancias a partir de una celda de referencia de 50 px. Las consultas de `src/maze.mjs` leen el mapa vigente: tanto una nueva ronda como un salto en la repetición sustituyen ese objeto.

## Panel Debug

Activa **Debug** en ajustes o pulsa **F3**. El panel se sitúa al lado del lienzo en pantallas anchas y debajo en pantallas estrechas. Indica FPS del bucle, dibujos por segundo, tiempo de simulación y dibujo, memoria y estado de los tanques. Las coordenadas son locales al laberinto y las celdas empiezan en `0,0` en la esquina superior izquierda. La velocidad usa la distancia que realmente avanzó el tanque en el último paso.

El porcentaje de CPU corresponde al tiempo que el código del juego pasó simulando y enviando órdenes de dibujo. La RAM indica el uso estimado de memoria JavaScript cuando el navegador lo publica. La GPU muestra el nombre que WebGL exponga, sin porcentaje de utilización. El panel actualiza el texto como máximo cuatro veces por segundo. Apagarlo desactiva los muestreos y la actualización del panel.

## Dónde ajustar el comportamiento

- **Movimiento y derrape.** Busca `moveTank()` y `faceRotation()`. Las caras laterales y los extremos usan las mismas reglas de contacto. Los umbrales frontal y trasero indican cuándo conservar la orientación o apoyar la trasera. El filtro de contacto se aplica a todas las caras relevantes de una unión en T.
- **Controles.** `src/controls.mjs` asigna E/S/D/F y Q o flechas y M según el jugador, conserva pulsaciones breves hasta el siguiente paso y entrega la orden de Laika sin alterar su IA. `src/controls.mjs` también gestiona las teclas de menú, ajustes, Debug y repetición, así como la pantalla de confirmación. Al iniciar, entrega la selección a `beginMatch()` en `game.js` para crear la ronda y la grabación.
- **Ratón.** `mouseGuideDistance()` fija la distancia entre el tanque azul y el centro de su círculo. `mouseFollowStep()` usa la misma distancia para frenar y `slideTowardPointer()` guía el contacto junto a un muro.
- **Fragmentos.** La mina y la granada llaman a `spawnFragments()`. `fragmentFlightTicks` es el tiempo máximo en vuelo y `fragmentWallTicks` controla la breve permanencia tras el impacto. La detección comprueba el recorrido completo del paso.
- **Misiles.** Busca `updateProjectile()` en `src/weapons.mjs` y `spriteAngle()` en `src/graphics.mjs`. El buscador dibuja el ángulo de su trayectoria. El remoto tiene además una orientación controlada por el jugador.
- **Rayo de muerte.** La tecla de ataque inicia `deathCharge.mp3` y bloquea el tanque durante 40 pasos de 40 ms. Al completar los 1,6 s se detiene esa pista y comienza `deathray.mp3` junto con el haz, que permanece 36 pasos. El juego empieza a reproducir el audio de carga en el segundo 0,49 del MP3 para que el tramo restante dure 1,6 s a velocidad normal. Los fotogramas incluyen `chargeTicks` y `durationTicks`. Las grabaciones de 50 pasos mantienen la carga de 2 s y su audio. El visor interpreta las primeras grabaciones con sus 15 pasos de carga y 30 de disparo. `traceDeathRay()` en `src/weapons.mjs` calcula el recorrido cuando termina la carga. El radio mínimo limita la curvatura y `deathRayAimAssist` permite cerrarla más cuando el cañón apunta cerca del blanco. `drawDeathRay()` añade pulsos y chispas.
- **Laika.** [src/laika.mjs](../src/laika.mjs) elige destino y maniobra, prevé amenazas y comprueba si el disparo puede alcanzar a un rival. Usa las mismas funciones de movimiento e impacto que la partida. Consulta sus decisiones y ajustes en [Laika.md](Laika.md).
- **Dibujo y rendimiento.** El índice de muros descarta candidatos lejanos antes de hacer las mismas pruebas de contacto. Conserva el orden de los muros. El caché del marcador y la interpolación trabajan solo con la presentación.

Los botones de modo, Repeticiones, Opciones y Pantalla completa usan `media/audio/click.mp3`; Sonido conserva su lógica de silencio y su efecto existente.

El diálogo de Opciones define sus estilos en `style.css`. Los tres selectores conservan el comportamiento nativo y personalizan el desplegable cuando el navegador admite `base-select`.

En Experta, la intercepción en pasillos con colisiones avanzadas también prevé el misil remoto según el rumbo actual del jugador. Al doblar una esquina, Experta puede probar un arco más lento cuando el primero toca la pared. Los contornos se dibujan sobre el retrato de Laika en la zona compartida con el tablero. F3 muestra los contornos en todo el tablero.

## Guiado del buscador

Después de 50 pasos, `homingRoute` compara rutas por celdas. Para todos los lanzadores, un rival tiene prioridad si su recorrido supera al del dueño en dos celdas o menos. La frecuencia del aviso sonoro usa la longitud real. Entre celdas, `steerHoming` corrige la velocidad lateral hacia un punto situado al 68 % del tramo entre centros. Al entrar en la celda del objetivo recupera la persecución directa.

## Colisiones avanzadas entre armas

El formulario de `index.php` usa `advancedCollisions`. `game.js` lo guarda con la clave `tank-trouble-advanced-collisions`. En cada paso, `stepSimulation()` elige el ciclo clásico o `updateAdvancedWeapons()`. Los dos comparten la preparación de los disparos, el guiado, los impactos en tanques, las detonaciones y la devolución del control en `src/weapons.mjs`.

En `src/weapon-collisions.mjs`, `advanceWeapons()` divide los 40 ms en siete tramos y reparte entre ellos los 70 avances del láser. Los radios de `RADII` se escalan con el tablero. Un barrido sobre X reduce los pares candidatos. `impactTime()` calcula el primer contacto de dos discos en movimiento relativo para resolver los choques por orden temporal. `scatter()` trata los impactos oblicuos como choques elásticos de masas iguales. El margen de 15° respecto a las direcciones opuestas permite que dos disparos casi frontales se anulen aunque la puntería difiera ligeramente.

Cada bala básica guarda su velocidad de lanzamiento en `launchSpeed`. Tras un desvío oblicuo, el simulador compara cada bala por separado con el 40 % de esa referencia, incluso tras varios impactos. Una pérdida superior al 60 % retira la bala en ese subpaso y reproduce `poof`. Al perder exactamente el 60 % sigue en juego.

`intercept()` consume el proyectil y libera al dueño si seguía controlándolo. Las minas se consideran armadas desde el paso 20. Las esquirlas nuevas entran en el paso siguiente y comparten una referencia `burst` que evita que se destruyan al nacer. La tabla de [reglas de juego](../README.md#colisiones-avanzadas-entre-armas) resume las interacciones.

`clashRays()` vuelve a calcular los cruces de los rayos cargados antes de aplicar daño. Conserva el trazado original en `fullPath` y limita `path` al tramo activo. Cada haz usa un radio físico de `2.5 * worldScale()`. Si los ejes se cruzan, se usa su intersección. Si se tocan los contornos, cada trayectoria acaba en su propia punta y el destello queda entre ambas. Los haces enfrentados se bloquean donde sus contornos se alcanzan. El detector mantiene el bloqueo de la pareja que ya estaba en contacto. Cada haz adicional puede terminar en el costado de un tramo activo. Al desaparecer un emisor se recalculan las parejas. El dibujado distingue el núcleo principal de una descarga lateral pequeña. Los contactos próximos que comparten un haz mezclan sus colores alrededor de un solo destello dominante. Las repeticiones guardan el recorrido visible y el punto opcional `clash` para dibujar el destello sin volver a simular la física.

Con las colisiones avanzadas, un tanque que vaya a terminar de cargar en los próximos 120 ms puede aplazar el daño de un Death Ray rival. El efecto se limita al tanque que carga. Cuando sale el segundo haz, `clashRays()` resuelve cualquier bloqueo antes del daño. Si los haces no se tocan, el daño se aplica si el primer haz sigue alcanzando al tanque. El margen se aplica a jugadores y a Laika mediante el mismo ciclo de armas. `rayContact()` obtiene la entrada y la salida de la silueta usando la misma prueba que el daño. `guards` guarda los cortes visuales y permite mostrar un impacto posterior. `src/ray-display.mjs` interpola la longitud de los trazos con una curva suave de dos pasos. Cada emisor guarda su propia transición en `front`, también si se incorpora a un choque anterior. La simulación sigue trabajando con `path`. Los fotogramas nuevos guardan ambos campos para que el visor pueda reconstruir la animación al retroceder.

Laika Experta consulta `createCollisionTactics()` en `src/laika-collisions.mjs` después de elegir una evasión. Reutiliza `RADII`, `headOn()`, `impactTime()` y `touchesPath()` del simulador. El cálculo se realiza con copias. El choque entre proyectiles que se destruyen deja `interceptedBy` en cada uno para distinguir una defensa propia de una desaparición por otra causa. Las pruebas de `tests/laika-collisions.test.mjs` cubren el modo clásico, la reserva de disparos, el bloqueo tras el impulso, el contraataque, el láser y el alcance visible del rayo de muerte.

En `src/graphics.mjs`, `rayImpacts()` agrupa los puntos de contacto y busca los haces activos que los tocan. `drawRayImpact()` mezcla sus colores con un núcleo luminoso y chispas que siguen trayectorias parabólicas. La vibración se aplica solo al tablero mientras dura el choque y respeta `screenShake`. El tiempo de simulación controla tanto las chispas como la vibración para reproducirlas al buscar un fotograma.

Al destruir un tanque con un Death Ray y las colisiones avanzadas activas, `rayStrike()` captura el segmento final que llega al casco. `drawRayStrike()` dibuja sobre las partículas una estela del color del emisor y un destello que se desvanece en cuatro pasos (160 ms). La grabación guarda `rayStrikes` incluso cuando el haz ya ha expirado. Para una grabación local antigua, el visor puede reconstruir una baja si el único haz expiró tras un bloqueo, la curva reconstruida coincide con el recorrido guardado y la silueta confirma el impacto.

## Retrato de Laika

El marcador superpone el tanque en caché al retrato animado. Los fotogramas 1, 2 y 3 de DefineSprite_28 corresponden a reposo, sonrisa por baja propia y mueca al caer. El contorno del torso permanece fijo. La cabeza y las piezas robóticas visibles se animan por separado, con el movimiento interno recortado a la abertura del torso. Cada paso guarda la pose en portrait para reproducir parpadeos y reacciones al buscar por tiempo. Las grabaciones anteriores muestran el reposo. Del 20 de diciembre al 1 de enero, ambos incluidos, el retrato usa los fotogramas navideños 4, 5 y 6 según la fecha local del navegador. Laika también sonríe cuando su objetivo se destruye con su propia arma.

Laika Baby reproduce emotion al recoger una caja y al ganar la ronda. Con los sonidos de eventos activados, la última baja reproduce All eliminates si caen todos los tanques. La pantalla muestra un destello, desaturación progresiva, bordes oscurecidos y un movimiento de cámara con ondulación. El rótulo Todos eliminados aparece tres segundos después de la última baja. Las nuevas repeticiones guardan el paso de la última baja para reconstruir la transición.

## Hojas de estilo

style.css conserva el orden de la cascada mediante importaciones. Las hojas en src-css separan la base, la confirmación, el menú, los ajustes, la depuración, las reglas de pantalla y movimiento reducido, las repeticiones y el cronómetro.

## Límite de ronda

En Reglas locales se puede elegir un límite por ronda. El ajuste se guarda en el navegador y entra en vigor en la siguiente ronda. El cronómetro usa los pasos de simulación, así que se detiene al pausar. Si vence antes de que se resuelva la ronda, se inicia otra sin sumar puntos. Las repeticiones guardan el límite de cada ronda.

## Compilación estática

El comando `php build-static.php` genera el HTML y el Service Worker estático a partir de las plantillas del modo local. Consulta la [guía de publicación](publicacion-netlify.md).

## Repeticiones

La baja de Laika Baby se marca en rosa. El visor reconoce las partidas Baby antiguas a partir del color de su tanque. El misil buscador usa ese mismo rosa cuando persigue a Baby. Las armas que toman el color del cañón, como el láser, el rayo de muerte y las minas, también muestran la paleta rosa cuando las usa Baby.

`recordFrame()` captura el estado visible inicial y el de cada paso de 40 ms. Guarda cada cuadrícula una vez por ronda y registra tanques, armas, proyectiles, cajas, partículas, puntero, sonidos y marcador. Las pausas del juego quedan fuera del reloj de la grabación. `showReplayFrame()` reconstruye el estado que necesita el renderizador. Reutiliza el dibujo del juego y las poses anteriores sin volver a ejecutar la física, los controles ni Laika. El visor carga bloques de cinco segundos según la posición de reproducción.

Al salir al menú, IndexedDB guarda la partida y elimina las más antiguas de forma atómica. Una partida sigue en memoria hasta salir al menú. La caché del Service Worker guarda el juego y sus recursos para abrirlo sin conexión después de una visita con la instalación completa. Las actualizaciones de esa caché conservan IndexedDB. Si cambian los campos capturados o el contrato del renderizador, revisa el formato versionado de las grabaciones y la compatibilidad del visor.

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

## Dificultad Baby

En la preparación se elige Baby, Normal (predeterminada) o Experta. Baby usa `src/laika-baby.mjs` y puede recoger cajas. Revisa el objetivo cada 8 pasos tras una pausa inicial de 25 pasos. Espera al menos 64 pasos (2,56 segundos) entre decisiones de disparo. Su tanque y su retrato son rosados. Busca cajas cercanas cuando pierde de vista al rival, dispara la Gatling en ráfagas cortas y detona la granada por tiempo.
