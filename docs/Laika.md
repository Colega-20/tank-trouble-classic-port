# Laika

### Bucles en pasillos minados

Con el cañón y las colisiones avanzadas, Normal y Experta registran cuántas celdas les faltan hasta la primera mina del camino al rival. Tras 65 pasos (2,6 s) sin mejorar esa distancia, `breakMineLoop` intenta mantener un puesto de tiro accesible antes de la mina. F3 indica «Despejar ruta». La decisión se interrumpe frente a amenazas cercanas.

Laika busca cobertura antes de disparar. Si falta un refugio alcanzable, `fragmentEscape` compara retrocesos con giro hacia ambos lados y calcula cuándo llegarían las primeras esquirlas. Cuando aparecen, la evasión normal puede corregir la marcha. Las detonaciones en cadena siguen siendo peligrosas.

Prueba de referencia del 22/12/2026 a la 01:27, mapa 7. En los pasos 4650 y 5000, con un proyectil permitido y sin boost, se ensayaron tres dispersiones por dificultad y punto inicial. En los 12 tramos de hasta 370 pasos Laika disparó y detonó la primera mina. Sobrevivió en 11. En una segunda maniobra sin cobertura, Experta cayó durante una cadena de explosiones.

### Campos de minas densos

Normal y Experta cuentan las minas de cualquier dueño, incluidas las recién lanzadas. Hasta 36 celdas evitan equipar y colocar minas. De 37 a 64 el cupo es de tres y desde 65 es de seis. Al alcanzar el cupo, dejan las cargas equipadas en una caja en una esquina libre de su celda y recuperan el cañón. Si las esquinas están ocupadas, vuelven a intentarlo. El jugador puede recoger las cargas restantes.

Normal y Experta ensayan arcos consecutivos con el casco real antes de disparar para despejar. El plan combina giros sobre el eje y avance con velocidad gradual. Puede cambiar de lado varias veces si las minas alternan de posición. Laika revalida el siguiente movimiento si se acerca un proyectil, cambia la posición de una mina o aparece otro rival en la línea de fuego. Tanto el despeje habitual como la recuperación por atasco prueban el paso lateral antes de escoger el disparo.

Con el lanzaminas equipado y cupo disponible, Laika puede sembrar la ruta de un perseguidor mientras se aleja. Predice el punto de caída y comprueba que la mina se arme antes de que llegue el rival. Con físicas avanzadas también puede lanzar una mina sin armar contra una bala, un disparo de Gatling o un misil que venga por detrás. F3 muestra «Rodear minas», «Minar la retirada» o «Interceptar con mina» según la decisión.

Tras la última baja, Laika Normal y Experta mantienen el casco sobre una mina armada si hacerlo es seguro. Pueden girar y dar pasos cortos dentro del área de activación para esquivar. Si la espoleta ya corre o quedarse plantea más peligro, comparan salidas a pie y, en Experta, con impulso. Un impulso iniciado antes de la última baja puede frenar sobre la mina. F3 registra si Laika mantiene el contacto, esquiva o escapa.

En un callejón con una mina en la única salida, Normal y Experta prueban ambos bordes en cuanto detectan el bloqueo. Cada lado conserva maniobras con reversa, giro sobre el eje y avance. Si el casco no pasa y las físicas avanzadas permiten disparar a la mina, dejan el lanzaminas en una esquina y recuperan el cañón aunque quede cupo. Solo disparan a la mina si pueden retirarse a una posición cubierta. Si eso tampoco es viable, se apartan de la mina dentro del callejón y tratan un disparo que va a detonarla como aviso de explosión. Cuando salen los fragmentos, vuelven a evaluar la evasión.

Con colisiones avanzadas buscan un disparo con retirada a cubierto. Si no hay tiro seguro o las físicas son clásicas, pueden buscar desvíos por todo el mapa y ensayar pasos entre minas con el casco real. El planificador recuerda las entradas fallidas durante la ronda. Cada repetición aumenta el tiempo de descarte hasta cuatro veces el inicial. Cuando cambia el conjunto de minas se vuelven a evaluar esas entradas.

Ante un rival que se acerca o apunta a corta distancia, `escapePressure` simula la salida y comprueba que aumenta la separación. Si no encuentra un paso libre, intenta cruzar con impulso en Experta o a pie y corrige la trayectoria al aparecer los fragmentos.

En 16 simulaciones de hasta 230 pasos se combinaron Normal y Experta con ambas configuraciones de físicas. Las cuatro variantes salieron del callejón reconstruido con 12 minas y dos cargas equipadas. Sobrevivieron también en las cuatro variantes de una mina y las cuatro con un perseguidor y salida lateral. En el corredor cerrado con cruce forzoso sobrevivió Experta con impulso en ambas variantes. Normal cayó a pie en ambas. Son escenarios controlados con semilla fija y rival programado.

Si una mina comparte celda con Laika, el planificador prueba una salida libre, incluso en reversa. Si no quedan impulsos y el camino está cortado también busca un desvío temprano. Para completar una maniobra en zona densa exige 0,46 celdas de separación respecto a las minas. Experta con cargas conserva la opción de emplear el impulso.

La repetición de 11:09 del 22/12/2026 muestra paradas entre 2:26,04 y 2:59,60 y entre 4:18,56 y 4:33,08. Se reconstruyeron dos situaciones desde los pasos 3651 y 6334 con 40 minas en 80 celdas y 30 en 60, respectivamente. Cada tramo duró hasta 300 pasos con el recorrido del rival grabado, una bala en vuelo y cajas de minas. Las ocho combinaciones de mapa, dificultad y físicas pasaron de 7 a 8 supervivencias y de 0 a 4 eliminaciones del rival. La pausa más larga bajó de 12 a 1,36 segundos. La simulación puede terminar antes al caer un tanque.

### Defensa contra buscadores en pasillos

Con colisiones avanzadas y cero cargas, Experta intenta interceptar un buscador que ya la persigue por un tramo recto de menos de cinco celdas. `defendPassage` y `simulateInterception` en `src/laika-collisions.mjs` comprueban la orientación, el enfriamiento del boost, el tiempo de carga del arma y el guiado del misil. F3 muestra «Interceptar buscador» al ejecutar la maniobra. Si el tiro resulta inviable, se conserva la evasión.

La mina se lanza hacia atrás y debe interceptar antes de armarse. Para lanzar una granada se exige una retirada a cubierto de los fragmentos. La Gatling tiene dispersión aleatoria. El láser puede seguir avanzando tras el choque, por lo que se revisan sus rebotes. El Death Ray debe terminar de cargar a tiempo.

### Recuperación de bloqueos

Normal y Experta usan `src/laika-recovery.mjs` con ambas configuraciones de colisiones. El contador se reinicia al desplazarse más de 0,55 celdas desde el punto de referencia o al entrar en una maniobra de combate. Una espera de emboscada, una retirada tras disparar a una mina y el guiado remoto tienen prioridad.

| Tiempo sin avance | Respuesta |
| --- | --- |
| 0,32 s | Si hay varias minas, falta boost y el despeje con disparos no está disponible en modo clásico o por llevar minas, ensayar un paso preciso por la celda bloqueada. |
| 0,6 s | Recalcular el camino y descartar el punto de paso anterior. |
| 1,2 s | Simular combinaciones de avance, giro y reversa. La búsqueda se reparte entre pasos y admite como máximo una mina con salida protegida a pie. |
| 2 s | Excluir temporalmente la siguiente celda de la ruta. Normal la recuerda 4 s y Experta 8 s. |
| 3 s | Buscar una caja, un flanco, una posición para un rebote o una zona de patrulla. Si encuentra destino, emitir `thinking` una vez. |

La búsqueda ordinaria conserva diez posiciones por etapa en Normal y dieciséis en Experta. La búsqueda precisa duplica ese límite y cambia las órdenes cada dos pasos. Si todas las rutas quedan descartadas por celdas minadas, se ensayan salidas cercanas con la geometría del casco. Se prioriza la distancia por el laberinto y se evitan destinos que obligarían a regresar al encierro. Laika puede reintentar la maniobra cada segundo. El sonido de cambio de objetivo se reserva para una nueva zona de exploración.

Se reconstruyó el encierro en (127,6, 172), con orientación de 98°, dos minas y el lanzaminas equipado. Normal y Experta salieron en las cuatro combinaciones de dificultad y físicas y en ocho variantes de posición y salida, sin pisar las minas. En pasillos, Experta interceptó once de trece buscadores con colisiones avanzadas. Evadió los otros dos, uno con granada sin cobertura y otro con tiempo insuficiente para cargar el Death Ray. Son escenarios controlados.

En 24 escenarios de hasta 220 pasos, Laika sobrevivió 24 veces antes y después. Con físicas clásicas las eliminaciones del rival pasaron de 2 a 4 en 12 pruebas y con avanzadas de 6 a 8 en 12. Se repitieron seis casos por dificultad y configuración con las mismas posiciones y recorridos del rival. El promedio de la pausa de movimiento más larga por escenario bajó de 2,20 a 1,02 segundos. Esta medición incluye giros sobre el sitio. En el callejón con tres minas, las cuatro variantes salieron sin activar ninguna y eliminaron al rival.

### Desvíos y despeje de minas

Normal y Experta comprueban el siguiente movimiento de un desvío libre con el casco real. Así pueden alcanzar una bifurcación aunque seguir recto 24 pasos las llevaría a una mina. Si hay fuego próximo, la evasión sigue teniendo prioridad.

Con colisiones avanzadas, `clearMinedPassage` prioriza una mina visible y calcula el vuelo y la retirada. Si falta margen, busca otro puesto de tiro. `passageOnFoot` simula hasta 42 pasos, prefiere pasar sin contacto y solo admite una mina si encuentra refugio a tiempo. El cruce deliberado de varias minas se reserva a `mineCrossing` de Experta con impulso disponible. Comprueba la espoleta y exige cobertura frente a cada mina al final del impulso. Baby conserva su controlador independiente.

En ocho simulaciones con colisiones avanzadas se probaron cuatro casos en cada dificultad. Se reconstruyeron las dos minas y la bifurcación de la partida de las 23:15, un pasillo con cobertura y un lanzamiento de buscador. Ambas dificultades dispararon para despejar en los dos escenarios de tiro, recorrieron hasta 4,4 celdas en el desvío sin carga y sobrevivieron a las cuatro pruebas. Son tramos de hasta 220 pasos, no partidas completas.

Laika toma una decisión en cada paso de simulación, cada **40 ms**. Su comportamiento básico combina búsqueda de rutas, predicción de disparos y evasión. La dificultad **Laika
experta** añade observación, flanqueo e impulsos limitados. Se activa con la casilla de la pantalla previa a una partida contra Laika y viene desactivada. Funciona con uno, dos o
tres jugadores humanos.

La lógica vive en [src/laika.mjs](../src/laika.mjs). El módulo recibe el estado actual de la ronda y reutiliza las funciones de física de [game.js](../game.js). `inputFor()`
devuelve los controles del tanque. `createBoostState()`, `startBoost()` y `advanceBoost()` gestionan el impulso desde la ronda y el ciclo de simulación. La
[guía de continuidad](continuidad.md) explica cómo ejecutar el proyecto.

## Cómo decide

1. **Elige a quién seguir.** `laika(t)` puntúa a los rivales vivos. Suma distancia en celdas, giro necesario dividido entre 180° y una penalización de 2 si hay un muro entre ella y
   el rival. El rayo de muerte omite la penalización del muro. Resta 0,45 al objetivo actual para evitar cambiar de blanco por una diferencia pequeña. Gana el costo más bajo.
   Cuando pilota un misil remoto, calcula la decisión desde el misil.
2. **Elige un destino.** Normalmente se acerca al rival. Con el cañón básico considera cajas listas para recoger si el rival está oculto o la caja está más cerca. `route()` y
   `findPath()` guían el movimiento por las celdas cuando necesita rodear muros. Si detecta que está atascada, retrocede y vuelve a buscar ruta.
3. **Comprueba si debe esquivar.** `dodgeInput()` compara el movimiento previsto con otras maniobras y tiene en cuenta los rebotes de balas propias y ajenas. La experta pasa esa
   maniobra a `chooseBoost()`, que comprueba si basta para evitar los impactos antes de plantearse gastar una carga. Si cambia la maniobra para esquivar, ese paso se dedica a
   sobrevivir.
4. **Decide si dispara.** Simula el próximo movimiento sobre una copia del tanque y comprueba desde esa pose si el tiro tiene sentido. Puede aprovechar que el segundo jugador se
   cruza en la trayectoria aunque esté persiguiendo al primero.

### Intercepciones con las colisiones avanzadas

Solo Laika Experta consulta [laika-collisions.mjs](../src/laika-collisions.mjs) al activar **Colisiones avanzadas entre armas**. Puede usar estas tácticas con el contador de boost a cero. Se mantienen el límite de balas, la liberación del gatillo y el bloqueo de disparo posterior al impulso.

- **Defensa.** Tras elegir la evasión, prueba la salida del cañón desde la pose prevista. Busca un proyectil aislado a menos de 1,4 celdas que vaya a alcanzar esa pose. Para anular otra bala exige el mismo ángulo frontal que la física. El horizonte de contacto es de seis pasos como máximo. Ante un remoto o con un único hueco disponible lo reduce a dos porque el rival puede girar o dejarla sin munición. Rechaza rebotes, granadas, minas cercanas y amenazas simultáneas. Si la intercepción no es fiable, deja decidir a la lógica habitual.
- **Ataque.** Puede lanzar el láser desde la maniobra defensiva si prevé eliminar el proyectil en el primer paso y alcanzar directamente a un rival en tres pasos como máximo. Evita lanzar balas, misiles, granadas y láseres hacia un tramo activo de rayo de muerte que los consumiría al salir.
- **Contraataque.** La colisión real registra en el proyectil destruido qué tanque lo interceptó. Si fue Laika, puede omitir la pausa de observación hasta cuatro pasos después del contacto previsto. Vuelve a comprobar la puntería, los disparos propios en vuelo y la necesidad de escapar. La ventana caduca y no concede disparos extra.

### Evaluación con ocho escenarios fijos

Se repitieron en Chrome los mismos ocho duelos con colisiones activas, tablero de 8 × 8, posiciones, armas, controles programados y semillas de inicio idénticos en cada par (52310 a 52317). Se esperó al marcador para contar bajas posteriores al primer derribo. En los casos 2 a 4 Laika empezó sin cargas de impulso.

| Escenario | Antes | Después |
| --- | --- | --- |
| Bala frontal en pasillo | Victoria | Victoria |
| Misil remoto cercano | Empate | Victoria |
| Misil buscador en vuelo recto | Empate | Victoria |
| Proyectil de Gatling | Derrota | Victoria |
| Fuego cruzado de dos rivales | Victoria | Victoria |
| Mina armada cerca del rival | Victoria | Victoria |
| Láser de Laika frente a misil remoto | Derrota | Victoria |
| Dos rivales con cobertura | Victoria | Victoria |

Las cuatro victorias originales conservaron el paso de la baja decisiva y las cargas gastadas. La mejora de 4 a 8 victorias describe estos encuentros con entradas programadas. Los rivales humanos pueden variar el rumbo del misil, el movimiento y la cadencia de fuego.

### Cuando coinciden varias amenazas

`dodgeInput()` primero elige la maniobra con la evasión habitual de minas y proyectiles. Si esa maniobra cruza un rayo, una alternativa debe reducir el riesgo del rayo y conservar
por separado el riesgo calculado de minas y el de proyectiles, o reducirlos. Ante una granada en vuelo, añade una penalización por permanecer cerca de una posible detonación sin
cobertura. Tras detonar, usa las trayectorias de los fragmentos reales. Si un fragmento alcanzaría a Laika durante la maniobra normal y hay una ruta de impulso despejada, puede
gastar la carga. Laika vuelve a comparar las opciones en el siguiente paso.

`forecastEnemyBeams()` proyecta la punta y los rebotes del láser. Para el rayo de muerte, `beamRiskFor()` calcula una curva distinta para cada maniobra según dónde estaría Laika
cuando acabe la carga. Después de la carga utiliza la curva real. Las posiciones futuras de los demás tanques se estiman con sus posiciones actuales. `chooseBoost()` comprueba el
recorrido y la parada contra esas mismas amenazas, y `adjustBoost()` vuelve a hacerlo para decidir si conviene corregir el rumbo o frenar. Las dos funciones del impulso también
estiman el giro de los misiles.

### Curvas entre pasillos

`routeTank()` usa la ruta por celdas para apuntar a la próxima abertura. Si el trayecto directo queda demasiado cerca de un muro, vuelve a apuntar al centro de una celda.
`easeIntoTurn()` reduce el avance cuanto más cerrado es el giro y simula tres pasos con el contorno real antes de autorizar que Laika avance y gire a la vez. Las decisiones de
evasión se aplican después y pueden cambiar esa maniobra.

En 12 recorridos con dos curvas de 90°, reflejados en ambos ejes y con tres posiciones iniciales laterales, Laika llegó al destino en todos los casos. Los pasos dedicados a girar
casi sobre el sitio bajaron de 312 a 30, sin pasos con bloqueo de giro o atasco en esos recorridos.

### Decisiones según el arma

| Arma                     | Cuándo la usa                                                                                                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cañón básico y láser     | `firingLane()` prevé rebotes, comprueba si puede alcanzar a un rival y descarta ciertos retornos peligrosos. Antes de lanzar el láser también comprueba si puede quedarse momentáneamente quieta.                                                                             |
| Granada de fragmentación | Busca una trayectoria útil. Para detonarla manualmente requiere un rival visible desde la granada a menos de 55 unidades de referencia. `safeFragmentDistance()` pide más de 80 unidades de separación o un muro entre la granada y Laika.                                    |
| Mina                     | Compara los pasillos adyacentes visibles. En `exitScore`, la distancia al rival más próximo se puntúa en celdas. Un giro de 180° resta un punto y una mina a menos de media celda del destino resta dos. La coloca cuando está alineada con la salida y tiene espacio.        |
| Gatling                  | Comprueba que haya un tiro viable. Al iniciar una ráfaga concede hasta 15 pasos para completar el arranque. Una alineación posterior renueva un margen de seis pasos. Durante ese margen puede seguir disparando mientras esquiva si el rebote previsto no vuelve a su casco. |
| Misiles                  | Comprueba alineación, separación y espacio frente al cañón. Con el buscador prevé si el misil puede progresar hacia el rival o volver contra ella. Con el remoto dirige el misil por el laberinto.                                                                            |
| Rayo de muerte           | Simula la curva con `traceDeathRay()` y lo activa si alcanzaría a alguno de los rivales. También comprueba si quedarse quieta durante la carga es razonable.                                                                                                                  |

### Esquivas y pasos minados en Normal y Experta

Cuando una evasión sencilla todavía acerca el tanque a un proyectil, `dodgeInput` prueba girar y contragirar, o frenar brevemente antes de seguir. Frente a misiles también evalúa cruzar su rumbo por ambos costados si el impulso está en enfriamiento o faltan cargas. Cada paso usa el contorno del tanque y los rebotes previstos.

Normal y Experta buscan un desvío que excluya todas las celdas minadas. Si el paso sigue bloqueado durante ocho pasos, prueban trayectorias cortas junto al muro. Experta simula curvas de boost que pueden activar varias minas y elige la salida con mayor separación de las explosiones. Con colisiones avanzadas también pueden disparar desde una posición con retirada a cubierto. Si falta refugio, intentan tomar la esquina a velocidad normal y vuelven a evaluar la maniobra cuando aparece fuego cercano.

### Guiado de misiles y evasión sin impulso

El remoto compara cinco órdenes de giro durante 16 pasos. La puntuación incluye distancia por pasillos, rebotes, impactos y riesgo para el piloto. Laika vuelve a calcular la ruta desde el misil en cada paso. Baby limita su giro a 6° por paso, Normal y Experta a 15°.

Antes de lanzar el buscador, Laika simula 50 pasos de vuelo libre. Salvo un impacto previsto en los primeros seis pasos, Normal y Experta exigen que la ruta desde el punto de adquisición al rival sea al menos dos celdas más corta que la ruta hacia Laika. Baby admite el empate.

Normal y Experta consideran la distancia al lanzamiento y el recorrido hasta la futura posición del misil. Si el buscador las persigue tras adquirir blanco, vuelven a buscar una salida. Las maniobras contra guiado se reservan para la fase activa del buscador propio. Los rebotes y peligros cercanos se evalúan durante todo el vuelo.

En doce simulaciones basadas en la partida del 21/12/2026 a las 13:12, Laika pasó de 7 casos de autopersecución a 0. Se usaron las cuatro posiciones de lanzamiento en Normal, Experta y Experta sin cargas con ráfagas añadidas, con colisiones clásicas y hasta 250 pasos por caso. El rojo siguió sus posiciones grabadas y Laika eligió cuándo disparar.

Ante una persecución, Normal y Experta pueden ensayar la salida por los dos costados de una abertura. Con dos salidas y sin cargas también comparan ambas rutas. Baby evalúa la evasión al detectar un misil a menos de dos celdas.

## Cómo actúa Laika experta

Con el cañón básico evalúa el tiro desde la posición que ocuparía al terminar su movimiento, incluso si está esquivando. Conserva un hueco de munición para disparos cercanos y
directos. También evita repetir el tiro si otra bala propia puede llegar al mismo rival igual de pronto. Un peligro que requiere un impulso de emergencia sigue teniendo prioridad.
La espera de emboscada se reserva para un blanco aislado. En partidas con varios humanos, ver al tanque controlado por ratón cancela la pausa y favorece elegirlo como objetivo.
Esto también funciona cuando solo se unen el jugador del ratón y uno de teclado.

`expertApproach()` cambia la persecución con el cañón básico. Si ve al rival a menos de 3,6 celdas, normalmente observa durante **6 pasos (240 ms)** antes de intentar colocarse en
su flanco o retaguardia. Si ya está detrás y a menos de 1,55 celdas, aplaza el disparo durante **15 pasos (600 ms)** desde que detecta la oportunidad. Después de más de **48 pasos
(1,92 s)** de observación deja de insistir en la maniobra de rodeo.

Durante los **1 s de bloqueo tras el impulso**, `followRear()` intenta mantenerse a 0,62 celdas detrás del rival visible si está a menos de 1,8 celdas. Proyecta su avance y giro
hasta seis pasos y compara nueve combinaciones de dirección y marcha. Penaliza las minas, la cercanía excesiva a los tanques, perder de vista al rival y quedar en línea de tiro. En
los últimos siete pasos da más peso a apuntar. `dodgeInput()` puede cambiar la maniobra para esquivar. La espera de emboscada puede transcurrir durante el bloqueo. Al terminar
ambos plazos, la decisión de disparar sigue dependiendo del arma y de la trayectoria.

`chooseBoost()` decide si gasta una carga para acortar distancia, sorprender desde un flanco, escapar si un rival cercano le apunta o esquivar una trayectoria peligrosa. Para
atacar considera el rumbo del cañón. Para defenderse también prueba direcciones laterales, diagonales y hacia atrás. Simula cada recorrido con el mismo contorno que usa el tanque
real. Descarta rutas que chocan, pisan una mina, pasan demasiado cerca de otro tanque o terminan con Laika expuesta al cañón de un rival cercano. Comprueba balas hasta cuatro pasos
después de terminar el recorrido previsto.

Con la Gatling girando o frenando, Laika reserva el impulso para emergencias. Si prevé un impacto, detecta una mina activada cercana o va a pisar una mina armada, puede cortar la
ráfaga y escapar. Desde encima de una mina, acepta salir de su superficie mientras aumenta la distancia. Prefiere acabar tras un muro que intercepte la metralla. En una emergencia
también puede aceptar una salida parcial de al menos 0,65 celdas si el recorrido y la parada evitan los impactos previstos.

Con una granada en vuelo la experta puede gastar una carga para escapar de una emergencia. El impulso se aplaza mientras tiene un misil o un rayo activo y durante la transición de
ronda. En un impulso recto, el rumbo del desplazamiento puede diferir del ángulo del cañón. Las esquinas celestes muestran las cargas. Cada una se desvanece al consumirla y durante el impulso se
dibujan imágenes residuales de Laika.

### Sonidos de Laika

En un impulso de aproximación o emboscada, `playBoostArrival()` usa la posición final de Laika. Si hay un jugador vivo a dos celdas o menos con visión directa, suena `Faah sound effect.mp3`. Si queda lejos o un muro bloquea la línea recta, en ese momento suena `Dash Sound EffeDt.mp3`. Las evasiones y retiradas reproducen Dash al arrancar. Si un arma de Laika elimina a un rival mientras sus chasis o cañones se tocan, suena `Punch Sound Effect.mp3`. Estos eventos se guardan en las nuevas repeticiones.

### Curvas para buscar cobertura

Si hay rivales a la vista y el impulso recto elegido no termina tras un muro, Laika experta puede evaluar curvas para entrar en otra celda. Algunas cambian el rumbo hasta 180° con
correcciones de hasta 25° por paso. Compara las curvas con el mismo casco y las mismas previsiones de amenazas del impulso recto. Solo las elige si una pared tapa a los tiradores
inicialmente visibles, el destino queda fuera de la mira y la separación de minas peligrosas se conserva. Un impulso para acercarse sin presión sigue usando la trayectoria
habitual.

Ante un misil remoto enemigo, si la decisión habitual no activa un impulso y la evasión normal podría dejar a Laika muy cerca del misil, la experta prueba una retirada recta o
curva hacia cobertura. Exige una carga disponible y descarta trayectorias con impactos previstos. En 12 duelos controlados mantuvo las 2 victorias y prolongó una derrota de 3,28 a
4,32 segundos.

### Corrección y frenado durante el impulso

Desde el segundo paso, `adjustBoost()` compara seguir la curva prevista (si hay una), seguir recto, corregir hacia ambos lados y detenerse. Calcula el riesgo del recorrido restante
y de tres pasos adicionales. Considera muros, minas, proyectiles y la exposición a los rivales. Si frena, conserva las cargas restantes y empieza a contar el enfriamiento y el
bloqueo de disparo desde ese momento.

La corrección modifica el rumbo. En curva, el casco y el cañón acompañan el recorrido hacia delante o en reversa. La predicción y la ejecución comparten boostStep(): cuando cambia el rumbo, tryBoostArc prueba 12 subtramos con una dirección que varía gradualmente y giros del tanque de hasta 2° por subtramo. Comprueba el contorno antes y después de avanzar. Si algún subtramo choca, boostStep prueba dos arcos con menos variación de rumbo antes de usar el avance por tramos con el último ángulo seguro. En los arcos aceptados, el dibujo interpola las poses de los subtramos físicos, que se guardan también en las grabaciones nuevas. La estela usa el ángulo físico. Las correcciones improvisadas consumen parte de `turnLeft`, incluso si luego se corrige hacia
el lado contrario. El alcance se mide a lo largo de la curva. `missileForecast()` evalúa un remoto que mantiene el rumbo, uno que corrige hacia Laika y dos variantes que primero
giran a izquierda y derecha. Para el buscador reutiliza `homingRoute()`, la búsqueda por celdas del misil real, con la posición que tendría Laika en cada paso de la maniobra. Esto
permite proyectar giros al cambiar de pasillo. Laika revisa esas predicciones en cada paso y un cambio de rumbo del jugador todavía puede sorprenderla.

En una celda con una sola salida, si un buscador la amenaza, `dodgeInput()` compara el coste de girar sobre su eje, esperar la aproximación del misil y salir por cada lado del
pasillo en avance o reversa. La elección se revisa cada paso junto con las demás amenazas.

## Valores predeterminados del impulso

| Ajuste                       | Valor actual                                   | Dónde modificarlo en `src/laika.mjs`                                                                                                                  |
| ---------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Impulsos por ronda           | **4**                                          | `charges: 4` en `createBoostState()`. Las cargas se recuperan con el siguiente mapa.                                                                  |
| Corrección acumulada         | **45°** de correcciones improvisadas           | `boostTurnLimit` se asigna una sola vez al iniciar la maniobra.                                                                                       |
| Giro por paso                | **20°** improvisado, **25°** en curva prevista | `boostTurnStep` limita cada corrección de rumbo.                                                                                                      |
| Velocidad del impulso        | **3×** el avance normal                        | `boostSpeed = 3`. Multiplica el avance de referencia por paso de simulación.                                                                          |
| Distancia máxima             | **2,1 celdas**                                 | `boostDistanceCells = 2.1`. Cambia este valor para ajustar el alcance a la misma velocidad.                                                           |
| Duración                     | **Hasta 9 pasos (360 ms)**                     | `boostTicks` se calcula a partir de la distancia y la velocidad. El último paso recorre solo lo que falta. Un choque puede terminar el impulso antes. |
| Enfriamiento                 | **2 s** desde el final, 50 pasos               | En `advanceBoost()`, el valor `2000` en el cálculo de `boost.readyAt`.                                                                                |
| Bloqueo de disparo posterior | **1,0 s** desde el final, 25 pasos             | En `advanceBoost()`, el valor `1000` en el cálculo de `boost.fireAt`. También queda bloqueado el disparo durante el impulso.                          |

Cada avance de referencia recorre `4 * worldScale()`. Como `worldScale() = maze.scale / 50`, la distancia en celdas se conserva entre mapas de distinto tamaño. A velocidad triple,
el impulso recorre ocho pasos completos de 0,24 celdas y termina con 0,18 celdas en el noveno. Las 2,1 celdas equivalen a **350 ms de recorrido a esa velocidad** y el juego
registra el final en el noveno paso, a partir del cual cuenta el bloqueo de disparo y el enfriamiento. Para que vuelva a disparar 1,2 s después, cambia el valor `1000` a `1200`.

Si cambias el número de cargas, revisa también `drawChassis()`, que dibuja cuatro indicadores fijos. Con más de cuatro cargas, algunos impulsos carecerían de indicador. Si cambias
velocidad o duración, prueba huecos estrechos y bordes, y conserva `boostStep()` como cálculo compartido entre previsión y ejecución.

## Ajustes de comportamiento

| Quieres cambiar                                | Busca                                                  | Qué controla                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Que cambie de objetivo más o menos a menudo    | `cost` y `t.focusId` en `laika()`                      | Aumentar el descuento de 0,45 favorece mantener el blanco. Aumentar la penalización de 2 favorece blancos visibles.                                                                                                                 |
| Que se acerque más antes de frenar             | `d > 100` al calcular `forward` en `laika()`           | Distancia de avance normal cuando no sigue una ruta ni está dejando una mina. `d` está en unidades de referencia, donde cada celda equivale a 50.                                                                                   |
| Que se tome más tiempo para flanquear          | `elapsed < 6`, `elapsed > 48` y `ambushWaitTicks`      | Pausa de observación, límite del rodeo y espera en retaguardia. Ajusta esta última cambiando los 580 ms que `ambushWaitTicks` redondea a pasos completos.                                                                           |
| Que detecte antes que le están apuntando       | `exposedTo()`                                          | Considera exposición si está a menos de 1,8 celdas, dentro de 25° de la dirección del cañón del rival y sin muro de por medio. La misma regla también descarta destinos expuestos.                                                  |
| Que inspeccione más lejos para esquivar        | `dodgeInput()` y el filtro de balas en `chooseBoost()` | Controlan la evasión normal y la del impulso por separado. Ampliar el alcance o el horizonte hace que se simulen más trayectorias.                                                                                                  |
| Que dispare el cañón básico con más frecuencia | `simulationStep % 8 === 0` en `laika()`                | Cada ocho pasos, 320 ms, evalúa una oportunidad cuando el gatillo está libre. Esa condición también rige la evaluación de otros tiros que usan la misma rama. El resultado depende de la trayectoria y del límite de balas activas. |
