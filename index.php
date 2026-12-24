<?php
declare(strict_types=1);
$models = [
  'bullet' => [1, 2, 3], 'laser' => [5], 'frag' => range(7,11),
  'gatling' => [13,14,15], 'homing' => [17,18], 'deathRay' => range(20,31),
  'mine' => [35], 'remote' => [37,38]
];
$labels = ['laser'=>'Láser','frag'=>'Fragmentación','gatling'=>'Gatling','homing'=>'Buscador',
          'deathRay'=>'Rayo de muerte','mine'=>'Minas','remote'=>'Misil remoto'];
$modes = [
  [309, 'Jugar contra Laika', 'Enfréntate a Laika en este equipo'],
  [319, 'Dos jugadores', 'Batalla para dos en este equipo'],
  [330, 'Tres jugadores', 'Batalla para tres en este equipo'],
];
?><!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Classic Tank Trouble</title>
<link rel="icon" href="media/favicon.ico" type="image/x-icon">
<link rel="stylesheet" href="style.css">
<script type="module" src="game.js"></script>
<script defer src="register-cache.js?v=<?=hash_file('sha256', __DIR__ . '/register-cache.js')?>" data-worker="<?=isset($staticTarget) ? 'cache-worker.js' : 'cache-worker.php'?>"></script>
</head>
<body>
<div id="game-layout">
<main id="stage">
<canvas width="712" height="484" id="game" tabindex="0" aria-label="Classic Tank Trouble" data-models='<?=json_encode($models)?>'></canvas>
<div id="round-clock" role="timer" aria-label="Tiempo restante de la ronda" hidden>
  <svg viewBox="0 0 32 36" aria-hidden="true">
    <path d="M16 7V3M12 3h8M23 9l3-3" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="16" cy="21" r="13" fill="#222" stroke="currentColor" stroke-width="2"/>
    <path d="M16 10v2m0 18v2m-11-11h2m18 0h2" stroke="currentColor" stroke-width="1.4"/>
    <line class="clock-minute" x1="16" y1="22" x2="16" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <line class="clock-second" x1="16" y1="24" x2="16" y2="12" stroke="#ff7777" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="16" cy="21" r="1.5" fill="currentColor"/>
  </svg>
  <span>0:00</span>
</div>
<nav id="menu" aria-label="Partida local">
<?php foreach ($modes as $i=>[$sprite,$name,$hint]): ?>
<button type="button" data-mode="<?=$i+1?>" aria-label="<?=$name?>" aria-describedby="mode-hint-<?=$i+1?>">
  <span class="mode-art">
    <img class="mode-idle" alt="" src="media/ui/<?=$sprite?>.png">
    <img class="mode-active" alt="" src="media/ui/mode-<?=$i+1?>-active.png">
    <img class="mode-hint" id="mode-hint-<?=$i+1?>" alt="<?=$hint?>" src="media/ui/mode-<?=$i+1?>-info.png">
  </span>
</button>
<?php endforeach ?>
<span class="menu-laika" aria-hidden="true"></span>
</nav>
<section id="ready-screen" aria-label="Preparar partida" hidden>
  <div class="ready-players">
    <article class="ready-player" data-ready-key="KeyQ">
      <h2>Jugador 1</h2>
      <div class="ready-controls"><kbd class="fire-key">Q</kbd><span class="ready-arrows"><kbd>E</kbd><kbd>S</kbd><kbd>D</kbd><kbd>F</kbd></span></div>
      <p>Presiona Q</p>
    </article>
    <article class="ready-player" data-ready-key="KeyM">
      <h2>Jugador 2</h2>
      <div class="ready-controls"><kbd class="fire-key">M</kbd><span class="ready-arrows"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></span></div>
      <p>Presiona M</p>
    </article>
    <article class="ready-player" data-ready-key="Click">
      <h2>Jugador 3</h2>
      <div id="ready-mouse" type="button" class="ready-controls" aria-label="Confirmar jugador del ratón"><span class="ready-mouse-shape" aria-hidden="true"></span></div>
      <p>Clic izquierdo</p>
    </article>
  </div>
  <p id="ready-status" role="status"></p>
  <div id="ready-team">
    <label><input id="ready-coop" type="checkbox" checked> Juntos contra Laika</label>
    <div class="ready-difficulty-control">
      <label for="ready-difficulty">Dificultad de Laika</label>
      <input id="ready-difficulty" type="range" min="0" max="1" step="1" value="1" aria-valuetext="Normal">
      <div class="ready-difficulty-labels" aria-hidden="true">
        <span>Baby</span><span>Normal</span><span style="display: none;">Experta</span>
      </div>
    </div>
  </div>
  <button id="ready-back" type="button">← Menú</button>
</section>
<button type="button" id="open-replays"><span class="replay-sign"><span>Repeticiones</span></span></button>
<button id="settings" aria-label="Opciones y controles" title="Opciones y controles (P)"></button>
<button id="sound" aria-label="Sonido" title="Sonido" aria-pressed="true"></button>
<button id="full" aria-label="Pantalla completa" title="Pantalla completa">⛶</button>
<dialog id="settings-dialog" aria-labelledby="settings-title">
<form method="dialog">
<header class="settings-header">
<h1 id="settings-title">Opciones de partida</h1>
<details>
<summary>Controles</summary>
<p>Conduce con las flechas y dispara con <b>M derecho</b>. En multijugador, el primer tanque usa <b>E S D F</b> y <b>Q</b>. El tercero sigue al ratón y dispara con un clic.</p>
</details>
</header>

<fieldset class="weapon-options"><legend>Armas en las cajas</legend>
<?php foreach ($labels as $key=>$label): ?>
<label><input type="checkbox" name="weapons[]" value="<?=$key?>" checked><?=$label?></label>
<?php endforeach ?>
<div class="weapon-actions">
<button type="button" id="all-weapons">Activar todas</button>
<button type="button" id="no-weapons">Desactivar todas</button>
</div>
</fieldset>

<fieldset class="match-options"><legend>Reglas locales</legend>
<label for="bullet-limit">Disparos normales por tanque</label>
<select id="bullet-limit" name="bulletLimit">
<option value="1">1</option><option value="3">3</option><option value="5" selected>5</option><option value="8">8</option><option value="12">12</option>
</select>
<label for="crate-limit">Cajas simultáneas</label>
<select id="crate-limit" name="crateLimit">
<option value="1">1</option><option value="3" selected>3</option><option value="5">5</option>
</select>
<label for="crate-rate">Frecuencia de cajas</label>
<select id="crate-rate" name="crateRate">
<option value=".5">Alta</option><option value="1" selected>Normal</option><option value="2">Baja</option>
</select>
<label for="round-limit">Límite por ronda</label>
<select id="round-limit" name="roundLimit">
  <option value="0">Sin límite</option>
  <option value="30">30 segundos</option>
  <option value="60">1 minuto</option>
  <option value="120">2 minutos</option>
  <option value="180">3 minutos</option>
  <option value="300">5 minutos</option>
</select>
<label class="shake-option"><input type="checkbox" name="screenShake" checked> Sacudida en explosiones y choques de rayos</label>
</fieldset>

<fieldset><legend>Más opciones</legend>
<label style="display: none;" class="debug-option"><input type="checkbox" name="debug" aria-controls="debug-panel"> Debug <kbd>F3</kbd></label>
<label class="debug-option"><input type="checkbox" name="darkBoard"> Tablero gris oscuro (experimental)</label>
<label style="display: none;" class="debug-option"><input type="checkbox" name="advancedCollisions"> Colisiones avanzadas entre armas</label>
<label style="display: none;" class="debug-option"><input type="checkbox" name="alternateAudio"
  data-files="<?= htmlspecialchars(json_encode(array_map(fn($path) => substr($path, strlen(__DIR__.'/media/audio/Alternativos/')), glob(__DIR__.'/media/audio/Alternativos/{*,eventos/*}.mp3', GLOB_BRACE) ?: [])), ENT_QUOTES) ?>"> Usar sonidos alternativos</label>
<label style="display: none;" class="debug-option"><input type="checkbox" name="eventAudio" 
  data-files="<?= htmlspecialchars(json_encode(array_map('basename', glob(__DIR__.'/media/audio/eventos/*.mp3') ?: [])), ENT_QUOTES) ?>"> Activar sonidos de eventos</label>
<label class="debug-option"><input type="checkbox" name="recordReplays"> Grabar las próximas partidas</label>
</fieldset>

<footer>
<button id="exit" value="menu">Menú</button>
<button type="button" id="reset-settings">Restablecer</button>
<button class="resume" autofocus value="back">Reanudar</button>
</footer>
</form>
</dialog>
<dialog id="replay-history" aria-labelledby="replay-history-title">
<form method="dialog">
<header class="settings-header"><h1 id="replay-history-title">Repeticiones</h1></header>
<p role="status"></p>
<ol></ol>
<footer><button autofocus>Cerrar</button></footer>
</form>
</dialog>
<section id="replay-player" aria-label="Reproductor de partidas" hidden>
  <button type="button" id="replay-toggle">Pausar</button>
  <div class="replay-timeline">
    <input type="range" min="0" max="0" value="0" aria-label="Posición de la repetición" aria-describedby="replay-marker-legend">
    <div class="replay-markers" aria-hidden="true"></div>
  </div>
  <span id="replay-marker-legend" hidden>Blanco indica cambio de mapa. Verde, rojo, azul y negro indican la baja del tanque de ese color. Negro corresponde a Laika.</span>
  <output>0:00 / 0:00</output>
  <span class="replay-speed">
    <select aria-label="Velocidad de reproducción">
      <option value="0.25">0,25×</option>
      <option value="0.5">0,5×</option>
      <option value="1" selected>1×</option>
      <option value="2">2×</option>
      <option value="3">3×</option>
    </select>
  </span>
  <button type="button" id="replay-exit">Salir</button>
</section>
</main>
<aside id="debug-panel" aria-labelledby="debug-title" hidden>
  <h2 id="debug-title">Debug <kbd>F3</kbd></h2>
  <pre id="debug-performance"></pre>
  <h3>Tanques</h3>
  <pre id="debug-tanks"></pre>
</aside>
</div>
</body></html>
