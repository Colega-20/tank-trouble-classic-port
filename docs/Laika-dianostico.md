# Diagnóstico de Laika

## Resultados de las pruebas de decisiones

Son escenarios controlados del motor en el navegador. Los resultados describen esas situaciones y sirven como referencia para detectar regresiones al ajustar la IA.

| Decisión                             | Escenario                                                                                             | Resultado observado                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Abandonar la Gatling para sobrevivir | Mina activada y bala entrante, con la Gatling en reposo, girando o frenando, contra uno y dos humanos | Escapó en las seis combinaciones. En la prueba de control con el impulso en enfriamiento cayó en la trampa.                                                        |
| Corregir o interrumpir el impulso    | Amenaza aparecida durante el recorrido, probada contra uno y dos jugadores                            | Ante el remoto corrigió 20°. Ante el buscador o la mina frenó a las 0,48 celdas. En espacio libre completó las 2,1 celdas. La observación posterior duró 40 pasos. |
| Aprovechar el bloqueo para atacar    | Jugador que gira 90° en ambos sentidos tras el impulso                                                | En terreno abierto mantuvo la retaguardia durante los 34 pasos observados. Una pared puede impedir que complete el rodeo.                                          |
| Guiar su propio misil remoto         | Misil en vuelo de regreso, con el jugador detrás de Laika, 12 distancias iniciales por modo           | Antes del ajuste hubo 24 autoimpactos. Con el ajuste hubo 24 impactos sobre rivales y cero sobre Laika.                                                            |
| Conservar oportunidades de tiro      | 40 mapas con un rival y 40 con dos, jugadores quietos, alternando Laika normal y experta              | Antes y después hubo 38 impactos sobre 40 en individual y 37 sobre 40 en dúo. Ningún autoimpacto en esta muestra.                                                  |

**Ajuste del misil remoto.** En `remoteSafety()`, el horizonte de 24 pasos equivale a 960 ms. Antes de lanzar, prueba la salida recta desde la boca del cañón tras el movimiento
previsto. Durante el guiado, `guideRemote()` comprueba el giro deseado simulando la inercia y los rebotes. Si predice una vuelta contra su casco, evalúa mantener el rumbo o girar
15° por paso a cada lado. Entre salidas seguras prefiere la de mayor separación mínima. Si todas llevan a un impacto, elige la que da más tiempo para corregir. Repite la decisión
cada paso. Una devolución demasiado cercana puede dejarla sin espacio para recuperar el control.

### Intercepción y detonación de la experta

A menos de dos celdas de un rival, el remoto compara giros de 15° y rumbo recto para buscar un impacto en los próximos diez pasos. Con granada, además de la ventana habitual de 55 unidades, la experta puede detonar hasta 75 unidades si está cubierta por un muro y el siguiente paso alejaría la granada o cortaría la visión del rival.

En seis mapas por arma contra la IA normal con cañón, sin cajas y con límite de 500 pasos, la experta ganó 6 de 6 con remoto y 4 de 6 con granada antes y después. Dos rondas con granada quedaron abiertas en cada tanda. Se cuenta la primera baja de la ronda, incluso si ocurrió con el cañón después de gastar el arma.

## Cómo comprobar un cambio

### Uso defensivo del impulso contra misiles y granadas

Se compararon dos tandas de 60 escenarios por arma, con uno y dos rivales. En la segunda se cambiaron las posiciones iniciales, las semillas, los tiempos de detonación y la
secuencia de giro del misil remoto. Se midió la supervivencia hasta 55 pasos (2,2 s) y el total de cargas gastadas.

| Amenaza                  | Supervivencias antes → después | Cargas gastadas antes → después |
| ------------------------ | -----------------------------: | ------------------------------: |
| Bala                     |                      120 → 120 |                       120 → 120 |
| Misil remoto             |                      110 → 120 |                        120 → 50 |
| Misil buscador           |                      120 → 120 |                        120 → 74 |
| Granada de fragmentación |                      119 → 119 |                        120 → 99 |

En 43 escenarios con granada, Laika inició un impulso después de la detonación. Las comparaciones incluyen fuego cruzado y minas en una parte de los casos. Los resultados describen
enfrentamientos controlados del motor con jugadores simulados.

### Láser y rayo de muerte bajo fuego cruzado

Se compararon las supervivencias a los 30 pasos con y sin las nuevas previsiones. Las simulaciones utilizaron las colisiones y máscaras de los sprites del juego. Alternaron
dificultad normal y experta, uno y dos rivales y siete desplazamientos iniciales por tanda. Con el rayo de muerte también se probó un muro interior entre Laika y el atacante. En
las amenazas combinadas coincidían un rayo, una bala entrante y una mina armada próxima.

| Escenario                                | Casos | Supervivencias antes → después |
| ---------------------------------------- | ----: | -----------------------------: |
| Láser                                    |   112 |                        50 → 88 |
| Láser, bala y mina                       |   112 |                        36 → 56 |
| Rayo de muerte                           |   224 |                       58 → 224 |
| Rayo de muerte, bala y mina              |   224 |                       89 → 154 |
| Control sin rayos, con y sin bala y mina |   112 |                        98 → 98 |

La primera versión ganó 82 supervivencias netas en la combinación con rayo de muerte, con 15 casos que empeoraron. La versión actual añade 65 supervivencias respecto de la evasión
anterior a ambas versiones. En las 784 comparaciones individuales se conservaron todas las supervivencias de esa referencia. Los cambios de rumbo de un jugador o una mina que
estalla durante la maniobra pueden alterar la salida en una partida.

### Diagnóstico con rivales móviles

Se compararon las ocho armas iniciales en 128 rondas del motor del navegador. Para cada arma se combinaron cuatro semillas con dificultad normal o experta y uno o dos rivales
cooperativos. Los rivales simulados perseguían a Laika, giraban hacia ella y comprobaban su línea de tiro cada nueve pasos. Cada ronda se observó hasta la primera decisión de fin
de ronda o durante 400 pasos (16 s). El resultado cuenta quién seguía vivo al decidirse la ronda. Un cambio posterior de puntuación por proyectiles en vuelo queda fuera de esta
medición.

Antes de ajustar la IA, el láser obtuvo 15 victorias en 16 rondas, el remoto 14, y el cañón básico, la Gatling y el rayo de muerte obtuvieron 13 cada uno. El buscador, la granada y
la mina obtuvieron 11 cada uno. Con el buscador, las cinco derrotas se debieron a balas enemigas. Permitir un impulso de emergencia durante el vuelo del buscador produjo un
autoimpacto sin mejorar las victorias, por lo que se conservó la regla anterior.

Para explosivos se añadieron ocho semillas por arma, con las mismas cuatro combinaciones por semilla. Los totales incluyen el grupo inicial y la validación adicional. Las semillas
iniciales fueron `1253 + 231 * i` y las adicionales `9967 + 231 * i`, con `i` desde cero en cada grupo.

| Arma inicial (48 rondas cada una) | Victorias antes → después | Derrotas antes → después | Sin decidir antes → después | Muertes por fragmentos propios antes → después |
| --------------------------------- | ------------------------- | ------------------------ | --------------------------- | ---------------------------------------------- |
| Granada                           | 37 → 38                   | 10 → 10                  | 1 → 0                       | 3 → 2                                          |
| Mina                              | 21 → 18                   | 27 → 25                  | 0 → 5                       | 7 → 5                                          |

En `dodgeInput()` ambas dificultades evalúan minas armadas a menos de 1,8 celdas, incluso sin balas en vuelo. La puntuación penaliza pisarlas y quedar cerca de una mina activada
con visión directa. Con minas, esta cautela redujo las bajas propias y dejó más encuentros abiertos al límite de tiempo. Con granadas, un margen de detonación mayor y restricciones
extra al lanzamiento costaron oportunidades frente a rivales móviles. Se mantuvo el lanzamiento original y se ajustó la detonación manual. Estos resultados describen los mapas y
controles ensayados. Queda por estudiar cuándo puede retomar la ofensiva con una mina ya colocada y cómo responde a jugadores que amagan o cambian deliberadamente de objetivo.

### Pruebas manuales

En una segunda comparación con minas se midió el cambio en la elección del pasillo. En 64 rondas con rivales móviles, las victorias pasaron de 24 a 28, las derrotas de 32 a 30 y
las rondas abiertas de 8 a 6. En 32 rondas de validación con otras semillas hubo una victoria y una derrota más, con dos rondas abiertas menos. En las 96 rondas se mantuvieron
cinco bajas por fragmentos propios. El principal peligro siguió siendo el fuego enemigo. En otras 112 rondas con las siete armas iniciales restantes se repitieron los resultados
por arma antes y después del cambio.

Como comprobación del giro del impulso, se introdujo un misil buscador durante una evasión en campo abierto. En uno de los ángulos ensayados Laika consumió los 30° acumulados,
recorrió 2,1 celdas con una sola carga y sobrevivió los 40 pasos posteriores. Esto comprueba que la maniobra es posible. El resultado depende de la posición y rumbo del misil.

- Inicia una partida individual y una con dos humanos. Verifica primero la dificultad normal y luego la experta.
- En espacio abierto comprueba que el impulso se activa al acercarse, al flanquear y al esquivar. Con dos jugadores, coloca al segundo cerca del destino y comprueba si Laika elige
  otra salida.
- Cerca de un muro, observa si se detiene antes de invadirlo. Cuenta los usos y comprueba que los indicadores vuelven con el siguiente mapa.
- Mide los plazos desde el **final** del impulso. Comprueba que no dispara durante el desplazamiento ni antes de `fireAt`, incluso si recoge un arma. Verifica también qué pasa si
  una bala vuelve hacia ella tras rebotar.
- Pulsa **F3** para consultar posiciones, ángulos y pasos de simulación. Ejecuta `node --test` desde la raíz para comprobar geometría, colisiones y confirmaciones. Las pruebas
  automatizadas del proyecto aún no cubren las decisiones tácticas de Laika.
