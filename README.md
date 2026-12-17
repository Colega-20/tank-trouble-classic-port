# Tank Trouble · partida local

Port de Tank Trouble para navegador, con partidas locales de uno a tres jugadores, rival controlado por IA, laberintos y armas especiales. PHP sirve la página y JavaScript ejecuta el juego en Canvas 2D.

## Jugar en local

Necesitas PHP y un navegador moderno compatible con Canvas 2D y módulos JavaScript. Inicia el servidor desde la raíz del proyecto.

```sh
php -S 127.0.0.1:800
```

Abre [el juego](http://127.0.0.1:800/). Si ese puerto ya está ocupado, usa 8080 en el comando y en la dirección.

| Modo | Movimiento | Disparo |
| --- | --- | --- |
| Contra Laika | Flechas | M |
| Multijugador · Primer tanque | E para avanzar, D para retroceder, S y F para girar | Q |
| Multijugador · Segundo tanque | Flechas | M |
| Multijugador · Tercer tanque | Ratón | Clic |

El tanque azul sigue el puntero dentro de la ventana, incluidos los márgenes del tablero. En espacio libre se detiene con el puntero en el centro del círculo delantero. Si una pared lo bloquea, el puntero dirige el deslizamiento a lo largo de la pared.

Pulsa **P** para abrir los ajustes, **Esc** durante la partida para volver al menú y **F3** para alternar el panel Debug. En ajustes puedes elegir las armas de las cajas, su cantidad y frecuencia, el límite de disparos normales y la sacudida de pantalla.

## Armas

Cada tanque empieza con un cañón normal. Los siete interruptores del menú corresponden a las armas especiales que pueden aparecer en las cajas.

| Arma especial | Efecto |
| --- | --- |
| Láser | Guía y disparo que rebotan en las paredes |
| Fragmentación | Una segunda pulsación divide la esfera en fragmentos |
| Gatling | Mantén el disparo pulsado para acelerar y lanzar la ráfaga |
| Buscador | El misil persigue un blanco y su estela indica su color |
| Rayo de muerte | Se curva hacia sus blancos, atraviesa paredes interiores y continúa hasta el borde |
| Minas | Tres cargas que se ocultan al armarse |
| Misil remoto | El tanque se detiene mientras controlas el misil con los giros o el ratón |

## Rendimiento y caché

La física avanza a 25 pasos por segundo. El dibujo interpola el movimiento y apunta a 32 imágenes por segundo en los modos de uno y dos jugadores. El modo de tres jugadores dibuja al ritmo de refresco del navegador.

En localhost y HTTPS, un Service Worker guarda JavaScript, CSS, imágenes, fuentes y sonidos. La primera visita descarga los recursos. Cuando termina de instalarse una versión nueva de la caché, la página se recarga desde el menú. Una partida activa puede continuar hasta que vuelvas al menú.

## Desarrollo y publicación

La [guía de desarrollo](docs/desarrollo.md) describe la estructura, los ajustes de física y el panel Debug. Ejecuta `node --test` con Node.js 22 para comprobar geometría y colisiones. GitHub Actions verifica la sintaxis y ejecuta esas pruebas en cada push y pull request.

Sube el contenido de esta carpeta como raíz del repositorio. Si quieres ofrecer una partida jugable en línea, publica también los archivos en un servidor que ejecute PHP. El punto de entrada `index.php` requiere ese servidor.

Los gráficos, sonidos y la tipografía de `media/` proceden del material facilitado para el proyecto. Su permiso de redistribución queda por confirmar antes de publicar el repositorio.
