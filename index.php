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
  [309, 'Jugar contra Laika', 'Flechas y M'],
  [319, 'Dos jugadores', 'Dos jugadores con teclado'],
  [330, 'Tres jugadores', 'Teclado y ratón'],
];
?><!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tank Trouble</title>
<link rel="icon" href="media/favicon.ico" type="image/x-icon">
<link rel="stylesheet" href="style.css">
<script type="module" src="game.js"></script>
<script defer src="register-cache.js?v=<?=hash_file('sha256', __DIR__ . '/register-cache.js')?>"></script>
</head>
<body>
<div id="game-layout">
<main id="stage">
<canvas width="712" height="484" id="game" tabindex="0" aria-label="Tank Trouble" data-models='<?=json_encode($models)?>'></canvas>
<nav id="menu" aria-label="Partida local">
<?php foreach ($modes as $i=>[$sprite,$name,$hint]): ?>
<button type="button" data-mode="<?=$i+1?>" aria-label="<?=$name?>" aria-describedby="mode-hint-<?=$i+1?>">
  <img alt="" src="media/ui/<?=$sprite?>.png">
  <span class="mode-hint" id="mode-hint-<?=$i+1?>"><?=$hint?></span>
</button>
<?php endforeach ?>
</nav>
<button id="settings" aria-label="Opciones y controles" title="Opciones y controles (P)"></button>
<button id="sound" aria-label="Sonido" title="Sonido" aria-pressed="true"></button>
<button id="full" aria-label="Pantalla completa" title="Pantalla completa">⛶</button>
<dialog aria-labelledby="settings-title">
<form method="dialog">
<header class="settings-header">
<h1 id="settings-title">Opciones de partida</h1>
<details>
<summary>Controles</summary>
<p>Conduce con las flechas y dispara con <b>M</b>. En multijugador, el primer tanque usa <b>E S D F</b> y <b>Q</b>. El tercero sigue al ratón y dispara con un clic.</p>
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
<option value="3">3</option><option value="5" selected>5</option><option value="8">8</option><option value="12">12</option>
</select>
<label for="crate-limit">Cajas simultáneas</label>
<select id="crate-limit" name="crateLimit">
<option value="1">1</option><option value="3" selected>3</option><option value="5">5</option>
</select>
<label for="crate-rate">Frecuencia de cajas</label>
<select id="crate-rate" name="crateRate">
<option value=".5">Alta</option><option value="1" selected>Normal</option><option value="2">Baja</option>
</select>
<label class="shake-option"><input type="checkbox" name="screenShake" checked> Sacudida al explotar un tanque</label>
</fieldset>
<label class="debug-option"><input type="checkbox" name="debug" aria-controls="debug-panel"> Debug <kbd>F3</kbd></label>
<footer>
<button id="exit" value="menu">Menú</button>
<button type="button" id="reset-settings">Restablecer</button>
<button class="resume" autofocus value="back">Reanudar</button>
</footer>
</form>
</dialog>
</main>
<aside id="debug-panel" aria-labelledby="debug-title" hidden>
  <h2 id="debug-title">Debug <kbd>F3</kbd></h2>
  <pre id="debug-performance"></pre>
  <h3>Tanques</h3>
  <pre id="debug-tanks"></pre>
</aside>
</div>
</body></html>
