# Guía de continuidad de Tank Trouble

Las repeticiones citadas son referencias guardadas en el navegador donde se jugaron. Usa las condiciones descritas para reconstruir los escenarios en otra instalación.

Para reproducir un bucle en movimiento, revisa la grabación de 4:12 del 22/12/2026 a la 01:27 desde 3:06. Comprueba que Laika abandone el recorrido repetido, dispare y se retire. Consulta [Laika](Laika.md) para los escenarios.

F3 superpone las trayectorias simuladas de Laika. Comprueba que al alternarlo coincidan las poses reales, las cargas de boost y los disparos en una escena reproducible. Verifica también que las partidas anteriores sin `projections` sigan reproduciéndose.

Para comprobar el límite global usa `tests/laika-mines.test.mjs` y prueba una recogida en marcha. Cuenta las minas de ambos bandos, incluso recién lanzadas. Con el cupo lleno verifica que las cargas equipadas queden en una caja en la esquina libre y que Laika recupere el cañón. Contrasta un pasillo con hueco lateral y otro sin salida lateral con ambas físicas. Mide la posición de llegada además de la pausa máxima para detectar recorridos de ida y vuelta. Consulta [Laika](Laika.md).

Para verificar la salida de un callejón minado, coloca a Laika en la celda (2, 3) con el lanzaminas, sin boost y con dos minas en la salida. Comprueba que abandona el callejón y que no regresa al fondo al recalcular. Para el buscador, usa un pasillo recto de dos a cuatro celdas y prueba el cañón a 90°, 10°, −90° y 152° frente a un misil que viene desde la derecha. Con físicas clásicas corresponde esquivar. Consulta [Laika](Laika.md).

Para comprobar la recuperación, repite el callejón de las tres minas de las 22:29 en Normal y Experta con ambas configuraciones de colisiones. Revisa en F3 el estado, el tiempo sin progreso, las minas cercanas, las rutas descartadas y las cargas. El evento de audio `thinking` corresponde a elegir una zona nueva tras el bloqueo. Los umbrales y resultados están en [Laika](Laika.md).

Para revisar la navegación con minas, usa la repetición del 21/12/2026 a las 23:15 (6:10). Comprueba las dos minas de 2:00 a 2:06 y la bifurcación del segundo tramo de 3:43 a 4:30. Consulta [Laika](Laika.md) para los criterios de cruce. F3 permite contrastar los contornos durante la reproducción. Para probar audio alternativo, recarga después de añadir archivos porque PHP genera la lista al servir la página.

Este documento permite retomar el proyecto sin el historial del chat. Está dirigido a quien vaya a corregir errores, ajustar el juego o extraer funciones de `game.js`. Los nombres de funciones sirven como puntos de búsqueda aunque cambien las líneas. Si el código ha evolucionado, comprueba primero la versión que se ejecuta y actualiza esta guía junto con el cambio.

## Antes de editar

1. Localiza la raíz que contiene [index.php](../index.php), [game.js](../game.js), [style.css](../style.css), `src/`, `src-css/` y `media/`. Lee también el [README](../README.md) y la [guía de desarrollo](desarrollo.md).
2. Comprueba `git status --short`, `git diff` y `git diff --cached`. Hay antecedentes de archivos preparados, cambios posteriores y módulos sin seguimiento. Conserva las ediciones manuales del usuario. Evita reformatear todo el archivo por una corrección pequeña.
3. Confirma qué carpeta sirve el navegador. Compara en la pestaña Red una constante o función de la respuesta de `game.js` con el archivo editado.
4. Reproduce el problema antes de cambiar nada. Anota modo, mapa, arma, entradas, posición y resultado. Repite el caso después. Si el fallo solo ocurre con teclado físico, incluye una prueba física.

Para ejecutar desde la raíz del juego en PowerShell, usa una terminal para el servidor y otra para las verificaciones.

```powershell
php -S 127.0.0.1:8767
```

Abre http://127.0.0.1:8767/ mientras siga activo el proceso. PHP entrega la página y el manifiesto de caché. La partida corre en el navegador con módulos JavaScript y Canvas 2D. Node se utiliza para las pruebas. Abrir el PHP como archivo local impide que se ejecute.

## Alcance y preferencias

El proyecto adapta el juego local de la época de Flash. Se busca conservar la sensación de conducción, proporciones, armas, sonidos y legibilidad de los recursos disponibles. El juego funciona sin Ruffle. El alcance acordado incluye partidas locales de hasta tres personas y Laika. Garaje, foros y multijugador en línea quedan fuera del alcance actual.

Usa explicaciones y comentarios en español, nombres claros, ajustes pequeños y pruebas en partida. Documenta el motivo de los umbrales que afectan al control. Conserva la calidad visual al optimizar.

## Recorrido de una partida

| Etapa | Dónde empezar | Qué debe conservarse |
| --- | --- | --- |
| Carga | `index.php`, `imagesReady`, `applyOptions`, `resize` | PHP genera las tablas de fotogramas y opciones. Los contornos de las torretas necesitan imágenes cargadas. |
| Menú | `src/controls.mjs`: `openReadyScreen`, [createReadyCheck](../src/ready-check.mjs), `confirmReady`, `closeReadyScreen`, `start` | Una confirmación por participante, color y sonido `load`. Cancelar limpia el temporizador. |
| Partida | `start`, `setupRound`, `src/maze.mjs` | `start` fija las reglas y reinicia el marcador. `setupRound` crea otro mapa y tanques, conserva los puntos y limpia efectos y proyectiles. Incluso el primer mapa es aleatorio. |
| Simulación | `loop`, `stepSimulation` | Guardar poses previas, avanzar el reloj, conducir los tanques, consumir pulsaciones, actualizar cajas, proyectiles, minas, rayos, contornos y partículas en ese orden. |
| Conducción | `src/weapons.mjs`: `driveTank`; `game.js`: `moveTank`; `src/controls.mjs`: `control` | El control produce una intención. La conducción aplica restricciones del arma, movimiento y disparo. La IA también usa esta ruta. |
| Dibujo | `src/graphics.mjs`: `resize`, `render`, `drawBoard`, `drawTank`, `drawChassis`, `drawHud` | Interpolar con `visualPose`. Las colisiones leen la pose física. El marcador emplea una capa reutilizable. |
| Fin | `destroy`, `roundDecided`, `stepSimulation` | Al decidirse la ronda comienza una cuenta de 180 pasos. Los proyectiles aún pueden alterar el desenlace. Al llegar a 50 se puntúa, se vacía `displayPoses` y se elimina la sacudida. A cero se genera la ronda siguiente. |

`src/controls.mjs` guarda las teclas mantenidas y las pulsaciones breves de un paso. La conversión a movimiento y disparo depende del modo y del jugador; `driveTank()` en `src/weapons.mjs` sigue aplicando las restricciones de armas. La navegación por teclado, la confirmación y la selección de jugadores están en `src/controls.mjs`. `beginMatch()` en `game.js` crea la ronda y la grabación tras recibir esa selección.

**Regresión conocida.** Si el superviviente parece vibrar mientras cambia el mapa, revisa la invalidación de las poses al congelar la ronda. Interpolar repetidamente entre las dos últimas posiciones producía ese efecto. Prueba con el ganador en movimiento y con una eliminación doble.

## Modos, controles y equipos

| Selección | Flechas y M | E/S/D/F y Q | Ratón y clic izquierdo | Laika |
| --- | --- | --- | --- | --- |
| Contra Laika, modo 1 | Rojo si confirma | Verde si confirma | Azul si confirma | Negra, último id de la ronda |
| Dos jugadores, modo 2 | Verde | Rojo | — | — |
| Tres jugadores, modo 3 | Verde | Rojo | Azul | — |

En el modo 1, los identificadores humanos se asignan en el orden M, Q y clic, contando solo los controles que confirmaron. Laika ocupa el id siguiente y la ronda puede tener entre dos y cuatro tanques.

- En los controles de letras, E avanza, D retrocede, S gira a la izquierda y F a la derecha. El juego identifica las teclas mediante `KeyboardEvent.code`.
- En el modo 1, la primera confirmación (M, Q o clic izquierdo) abre una ventana de **3000 ms**. Al vencer, entran quienes hayan confirmado. Cuando todos los controles del modo confirman, se aplica **1500 ms** de espera desde la última confirmación.
- `heldReadyKeys` evita que una tecla de confirmación mantenida dispare al entrar. `keys` registra las teclas sostenidas y `taps` recoge pulsaciones breves entre pasos. Revisa también `keyup`, `blur`, `resetKeys` y Escape al tocar la entrada.
- `duoVsLaika` indica que confirmó el control de letras. `cooperative` se activa con la casilla «Juntos contra Laika» si hay al menos dos humanos. `expertMode` se activa por separado. Usa `tank.ai` para identificar a Laika y `tanks.length` para distribuir el marcador. El id de Laika depende de cuántas personas se unan.
- En cooperativo, `teammates` protege a los humanos entre sí. Se conserva el daño propio. Si sobrevive un humano y cae Laika, todos los humanos reciben el punto. Al añadir un arma revisa selección de objetivo, activación, daño y puntuación.
- El azul se detiene cuando el centro de la guía alcanza el puntero. `pointer`, `mouseGuideDistance`, `mouseFollowStep`, `slideTowardPointer` y `drawMouseGuide` deben coincidir. Prueba los márgenes exteriores, el borde superior y cambios de dirección junto al muro.

## Tiempo, escala y colisiones

La simulación avanza cada **40 ms**, 25 pasos por segundo. `loop` limita la recuperación a tres pasos por fotograma. Los modos 1 y 2 apuntan a 32 dibujos por segundo cuando se juega sin ratón. El modo 3 y las partidas contra Laika con ratón dibujan al ritmo del navegador. Cambiar la frecuencia de dibujo debe conservar velocidades, tiempos de armas y decisiones por paso.

El lienzo lógico mide 712 × 484. Las posiciones físicas son locales al laberinto. `maze.ox` y `maze.oy` lo sitúan en pantalla. `maze.scale` mide una celda y `worldScale()` equivale a `maze.scale / 50`. Para convertir entre celdas y posiciones usa `cell` y `center`. En [geometry.mjs](../src/geometry.mjs), 0° apunta arriba y 90° a la derecha. Usa `normalizeAngle` para la diferencia angular al cruzar ±180°.

1. `createMaze` y `calcReachable` generan celdas conectadas. `buildBoard` deriva los muros, los extremos unidos, el índice espacial, la máscara de píxeles y el trazado visual. Si cambia una pared, contrasta las representaciones.
2. `tankHull` combina chasis y torreta. `turretHull` obtiene el contorno de la imagen y `syncTurretCollision` comprueba si cabe el nuevo fotograma. Ignorar la torreta permite atravesar el muro con el cañón.
3. `moveTank` divide cada paso en cinco subpasos. En terreno libre el avance es 4 unidades de referencia, la reversa 2,5 y el giro 10° por paso. `tryTurn` es una función interna que captura el contorno y las variables del movimiento.
4. `wallContact` usa [collision.mjs](../src/collision.mjs) y conserva el orden de candidatos. `resolveTankContact` limita la corrección de penetración. El bloqueo de giro se basa en la normal de contacto, con las mismas reglas en toda la pared.
5. `brakeAgainstWall` reduce el avance según la incidencia. `faceRotation` alinea el tanque con la cara de contacto si no hay giro manual. Comprueba choques casi frontales, apoyo de la trasera, paso por una T y giro al salir de una esquina en ambos sentidos.

## Cómo seguir un arma

Busca el identificador en `index.php`, `turret`, `equip`, `shootWeapon` y el actualizador correspondiente. Hay **ocho tipos contando el cañón básico y siete armas en cajas**. La tabla de PHP vincula los identificadores con `media/turret/`. Mantén sincronizados el aspecto, la máscara de impacto, el audio, la interfaz y las decisiones de la IA.

| Identificador | Particularidad que conviene probar |
| --- | --- |
| `bullet` | Límite de balas activas por propietario, rebotes y daño propio. El cañón básico reproduce poof.mp3 al agotarse la vida de una bala en vuelo. |
| `gatling` | El disparo sostenido acelera el mecanismo. Soltarlo entra en frenado. Comprueba el sonido del motor al morir o salir. |
| `frag`, `mine` | Comparten `spawnFragments`. El barrido `firstWallImpact` evita atravesar paredes. 46 fragmentos por explosión, vida máxima de 40 pasos y contador de 3 al adherirse, limitado por la vida restante. |
| `homing` | `updateProjectile` dirige el buscador. El humo indica el blanco y `spriteAngle` debe seguir el rumbo real. |
| `remote` | El jugador controla el misil mientras su tanque espera. Revisa `heading` al rebotar y la devolución del control. |
| `laser` | Verifica la guía, los rebotes, la trayectoria efectiva y el riesgo de alcanzar al propietario. |
| `deathRay` | `traceDeathRay` atraviesa paredes internas y puede encadenar objetivos hasta el borde exterior. `deathRayHits` evalúa impactos. `drawDeathRay` dibuja los efectos. Un radio menor permite cerrar más la curva. |

`src/weapons.mjs` contiene el ciclo completo del arma: equipamiento, disparo, conducción durante el disparo, proyectiles, fragmentos, minas y rayos. `findPath()` está en `src/maze.mjs` porque lo comparten Laika y el misil buscador. Ambos módulos consultan el mapa y las entidades vigentes para soportar nuevas rondas y repeticiones.

### Colisiones opcionales entre armas

Con **Colisiones avanzadas entre armas** desactivada, conserva en `stepSimulation()` el orden clásico de proyectiles, minas y haces. Con la opción activa, `src/weapon-collisions.mjs` coordina los avances del mismo paso. Al añadir un arma física, revisa su radio, la respuesta de `intercept()` y la liberación del dueño. Mantén el daño y el dibujo de los rayos sobre el mismo `path`. El recorrido completo solo sirve para restaurar alcance al expirar el bloqueo o desactivar la opción. Usa `DEATH_RAY_RADIUS` como radio de referencia y recalcula los encuentros de un tercer haz sobre los tramos recortados. Con la opción activa, solo Laika Experta evalúa intercepciones directas en `src/laika-collisions.mjs`. Comprueba `interceptedBy` antes de adelantar un contraataque. Conserva la evasión habitual como alternativa y revisa las [pruebas de Laika](Laika.md#evaluación-con-ocho-escenarios-fijos) al ajustar esta decisión.

Ejecuta `node --test tests/weapon-collisions.test.mjs` y comprueba en partida que el tanque se pueda mover al perder un misil remoto. Prueba un cruce de tres rayos, deja que uno termine antes y revisa ese instante en una repetición con la opción desactivada.

El destello de los rayos se dibuja al reunirse los frentes visibles. Al probar tres o cuatro emisores, comprueba que cada punta lateral toque un tramo activo y que el núcleo principal permanezca conectado a sus dos emisores. Para revisar una defensa, comprueba el contacto en el casco, el avance y retroceso durante 80 ms, y el tramo posterior si se alcanza a otro tanque. Las grabaciones anteriores a los campos `front` y `guards` conservan sus trayectorias guardadas. Comprueba la mezcla de colores, las chispas y la vibración con **Sacudida en explosiones y choques de rayos** activada y desactivada, también en el visor.

## Laika normal y experta

Para revisar un bloqueo por minas, reproduce la partida contra Laika del 21/12/2026 a las 22:29 desde 2:52. A las 2:56 hay tres minas propias en la salida. Comprueba el paso a pie, el cruce con boost, el tiro con cobertura y los desvíos con varias celdas excluidas en `findPath`.

Para revisar la autopersecución, usa los cuatro lanzamientos de las 13:12 del 21/12/2026 (18,72 s, 33,96 s, 67,12 s y 106,28 s). Mide tanto el primer blanco como los cambios posteriores. Inicia las pruebas con el arma equipada para incluir la decisión de aplazar el disparo.

Para reproducir fallos de guiado del 21/12/2026, revisa la partida de las 12:35 desde 0:20 y el remoto de 2:09. En la de las 12:32, el verde esquiva su buscador desde 0:41,56 y 0:59,68. El visor muestra poses grabadas. Para comprobar cambios de IA hay que simular de nuevo con el mapa y las posiciones iniciales.

Al modificar la evasión, prueba una ráfaga, fuego cruzado y ambos misiles sin cargas. Para un paso minado, comprueba que Normal pueda provocar la explosión con un disparo y alcanzar un muro. En modo clásico, prueba a Experta con boost disponible y a Normal con una esquina cercana. La comprobación de rutas admite excluir una celda durante la búsqueda de un paso alternativo.

La IA vive en [src/laika.mjs](../src/laika.mjs). `laika` compara distancia, visibilidad, giro necesario y objetivo anterior. `routeTank` busca una salida por celdas usando `findPath`, que el juego comparte con el misil buscador. `forecastBullet` anticipa trayectorias y `dodgeInput` compara maniobras. `firingLane` evalúa posibles impactos y rebotes peligrosos. El modo de previsualización de `moveTank` debe trabajar sobre una copia y evitar efectos de la partida.

La dificultad experta se elige antes de empezar. Solo la IA experta recibe `t.boost` en `setupRound`. La habilidad es propia del tanque y se renueva al cambiar de ronda. `equip` puede cambiar el arma durante esa ronda sin regalar cargas.

- `expertApproach` dirige la aproximación con cañón básico. Observa durante 6 pasos, busca un flanco y puede esperar 15 pasos (600 ms) al alcanzar la retaguardia. Durante el bloqueo posterior al impulso, `followRear` anticipa el giro del rival cercano para mantenerse detrás y preparar la puntería. La evasión conserva prioridad.
- `chooseBoost` considera retirada, evasión, acercamiento y sorpresa. Comprueba rutas con una copia del tanque, balas previstas, proximidad de rivales, minas y exposición al disparo. Hay restricciones mientras controla otras armas. Revisa las condiciones de entrada antes de cambiar su frecuencia.
- `driveTank` llama a `startBoost` para consumir una carga al iniciar. `advanceBoost` y `boostStep` avanzan a triple velocidad hasta 2,1 celdas en un máximo de 9 pasos, con el último paso limitado a la distancia restante. En línea recta puede moverse lateralmente o hacia atrás. En curvas, boostStep gira el tanque con comprobaciones del mismo contorno que usan la predicción y la ejecución.
- Tiene **4 cargas**, **2 s de enfriamiento** y **1 s sin disparar al terminar**. Durante el impulso se omite la ruta normal de disparo. Laika puede planificar una curva hacia otra celda si con ella termina tras una pared. `adjustBoost` vuelve a evaluar la ruta en cada paso y conserva las correcciones improvisadas de hasta 20° por paso y 45° acumulados. Tanto al frenar como al completar el recorrido, `advanceBoost` fija `fireAt` y `readyAt` a partir de `simulationStep`. Véase [Laika.md](Laika.md).
- `drawTank` dibuja las imágenes residuales y `drawChassis` atenúa una esquina celeste por carga. La experta omite las marcas de derrape. Comprueba la transición al recoger otra arma y el reinicio de las cuatro esquinas.

## Cómo mover funciones sin romper dependencias

`game.js` es un módulo que agrupa el estado dentro de una función autoejecutable. Muchas funciones leen variables del cierre. Antes de extraer una, identifica sus lectores, las escrituras y los efectos sobre objetos compartidos.

1. Busca definición y llamadas con `rg -n 'nombreFuncion' game.js src tests`. Identifica si recibe una pose física, una pose interpolada o una copia de predicción.
2. Extrae primero cálculos que acepten datos y devuelvan resultados. Sigue los ejemplos de `geometry.mjs`, `collision.mjs` y `ready-check.mjs`. Pasa las dependencias necesarias por parámetros. Evita importar `game.js` desde los módulos que este carga.
3. Si una función necesita el laberinto o las listas de entidades, recuerda que `setupRound` sustituye objetos y que varios actualizadores reemplazan arrays con `filter`. `src/maze.mjs` consulta el mapa vigente mediante un proveedor para cubrir también los cambios de mapa del visor. Una referencia capturada al iniciar puede apuntar a la ronda anterior. Prueba siempre un segundo mapa.
4. Conserva el orden de simulación y separa los efectos reales de las previsiones. Un cálculo de IA que simula un disparo debe evitar consumir munición, reproducir sonidos o modificar el tanque real.
5. Ejemplo práctico para extraer el impulso. `boostStep` necesita el contorno, la consulta de muros, la escala y el vector de dirección. La previsión y la ejecución deben llamar al mismo cálculo. Deja el consumo de cargas en `driveTank`, los plazos en `advanceBoost` y los efectos en el dibujo. Compara recorrido previsto y real en un pasillo y junto a un muro.

## Historial y reproducción

La opción **Grabar las próximas partidas** se lee al iniciar la partida. `recordFrame()` captura el estado que consume el renderizador después de cada paso. Al volver al menú, `src/replays.mjs` conserva las diez partidas más recientes en IndexedDB. `src/replay-player.mjs` controla reproducción y búsqueda por tiempo. El Service Worker guarda la página y los recursos, mientras que IndexedDB conserva el historial por dirección del juego.

Cuando cambies armas, efectos o el marcador, comprueba que el visor recibe los nuevos campos y que sigue dibujando repeticiones guardadas.

## Diagnóstico, caché y entrega

**Incidente resuelto del teclado.** El usuario confirmó cortes de entrada incluso en línea recta, en copias anteriores y en varios navegadores. Lo solucionó pulsando y soltando Shift, Ctrl, Alt y Win y desconectando el cable USB del teclado. Fue un incidente distinto del contragiro reproducido cerca de una punta de muro. Si reaparece, observa si llega un `keyup` inesperado, si se pierde el foco o si se detiene la imagen antes de modificar la física.

Si existe [prueba-local.html](../prueba-local.html), ábrelo desde el servidor para observar teclas de movimiento, pérdida de foco y pausas superiores a 80 ms. Es una utilidad temporal de diagnóstico. El intervalo máximo es el del navegador. Para observar la partida usa F3 o Debug en ajustes. [debug.mjs](../src/debug.mjs) distingue FPS del bucle, dibujos y tiempo de simulación. La CPU corresponde al tiempo del juego, la memoria al montón JS cuando está disponible y la GPU al nombre del renderizador.

[cache-worker.php](../cache-worker.php) calcula una versión por contenido de `game.js`, `style.css`, `register-cache.js`, `src/`, `src-css/` y `media/`. Los archivos nuevos dentro de esas carpetas entran automáticamente. Si mueves un recurso fuera, revisa el manifiesto. Conserva las respuestas parciales de audio. [register-cache.js](../register-cache.js) gestiona la actualización al volver al menú. Si ves una versión vieja, comprueba origen, ruta, estado del trabajador y errores de carga. Vuelve al menú con las opciones cerradas.

### Comprobaciones antes de entregar

```powershell
php -l index.php
php -l cache-worker.php
Get-Content -Raw game.js | node --input-type=module --check
node --check register-cache.js
node --test
git diff --check
git status --short
```

El [flujo de GitHub Actions](../.github/workflows/verify.yml) usa Node 22. Si el entorno restringe la creación de procesos, se ha usado `node --test --test-isolation=none` en Node compatible. Las pruebas actuales cubren geometría, contactos, barrido de fragmentos y confirmaciones. Para cambios de juego completa las pruebas relevantes en el navegador.

| Área modificada | Caso mínimo de comprobación |
| --- | --- |
| Menú y rondas | Contra Laika, confirma con cada control por separado, con dos combinados y con los tres. Prueba Escape durante la cuenta y verifica también los modos de dos y tres jugadores. Cruzar un cambio de mapa. |
| Movimiento | Recta y giro sostenidos con ambos teclados, reversa, esquina libre, unión en T, muro exterior y ratón cerca de bordes. |
| Armas | Recoger la caja junto a una pared, disparar, comprobar rebote o alcance, daño propio y aliado, volver al cañón básico. |
| IA | Normal y experta con uno, dos y tres humanos. Probar cooperativo y todos contra todos. Anotar cargas, plazos, seguridad del destino y puntuación. |
| Repeticiones | Activa la grabación, juega hasta el cambio de mapa, vuelve al menú, recarga y comprueba pausa, búsqueda, velocidad y salida. Guarda once partidas y verifica que queden las últimas diez. |
| Renderizado | Comparar con y sin Debug, redimensionar, pausar, reanudar y comprobar que el superviviente queda quieto. |

En la entrega indica qué se reprodujo, qué se cambió y qué quedó sin comprobar. Distingue pruebas automatizadas, escenarios simulados y partidas con controles físicos. Antes de publicar revisa los archivos sin seguimiento, especialmente módulos importados y recursos nuevos. Sigue la [guía de Netlify](publicacion-netlify.md) para publicar sin backend.

## Dificultad Baby

Consulta la [guía de desarrollo](desarrollo.md#dificultad-baby) para los tiempos y el comportamiento de Baby.
