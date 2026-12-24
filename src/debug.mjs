const REFRESH_MS = 250;
const MEBIBYTE = 1024 ** 2;
const WEAPONS = {
  bullet: 'Cañón normal',
  laser: 'Láser',
  frag: 'Fragmentación',
  gatling: 'Gatling',
  homing: 'Buscador',
  deathRay: 'Rayo de muerte',
  mine: 'Minas',
  remote: 'Misil remoto',
};

// La consulta es opcional y se hace una vez, en un lienzo distinto del juego.
function readGraphicsRenderer() {
  let context;
  try {
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    context = probe.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    const info = context?.getExtension('WEBGL_debug_renderer_info');
    return info ? context.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'no disponible';
  } catch {
    return 'no disponible';
  } finally {
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export class DebugPanel {
  constructor(panel, layout, toggle, stepMs) {
    this.panel = panel;
    this.layout = layout;
    this.toggle = toggle;
    this.performanceText = panel.querySelector('#debug-performance');
    this.tankText = panel.querySelector('#debug-tanks');
    this.stepsPerSecond = 1000 / stepMs;
    this.positions = [];
    this.enabled = false;
    this.renderer = null;
  }

  // Cada línea conserva su texto, pero recibe una clase para que el panel
  // distinga métricas, estado del juego, recursos y datos de los tanques.
  paint(pre, text, type) {
    const palette =
      type === 'performance'
        ? ['state', 'timing', 'timing', 'state', 'timing', 'memory', 'gpu', 'canvas', 'map', 'resources', 'resources']
        : ['tank-name', 'tank-angle', 'tank-position'];
    pre.replaceChildren();
    text.split('\n').forEach((line, index) => {
      const row = document.createElement('span');
      row.className = palette[index % palette.length] ?? 'detail';
      row.textContent = line;
      pre.append(row);
      if (index < text.split('\n').length - 1) pre.append(document.createTextNode('\n'));
    });
  }

  setEnabled(enabled) {
    this.toggle.checked = enabled;
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.panel.hidden = !enabled;
    this.layout.classList.toggle('debug-visible', enabled);
    this.positions.length = 0;
    this.resetWindow(0);
    if (!enabled) return;
    this.paint(this.performanceText, 'Midiendo rendimiento…', 'performance');
    this.paint(this.tankText, 'Esperando la primera muestra…', 'tanks');
    if (this.renderer === null) {
      setTimeout(() => {
        if (this.enabled && this.renderer === null) this.renderer = readGraphicsRenderer();
      }, REFRESH_MS);
    }
  }

  resetWindow(now) {
    this.windowStart = now;
    this.frames = 0;
    this.draws = 0;
    this.steps = 0;
    this.simulationMs = 0;
    this.drawingMs = 0;
    this.longestFrameMs = 0;
  }

  beforeStep(tanks) {
    for (const tank of tanks) {
      const sample = this.positions[tank.id] ?? (this.positions[tank.id] = {});
      sample.tank = tank;
      sample.x = tank.x;
      sample.y = tank.y;
    }
  }

  afterStep(tanks) {
    for (const tank of tanks) {
      const sample = this.positions[tank.id];
      if (!sample) continue;
      sample.speed = sample.tank === tank && tank.alive ? Math.hypot(tank.x - sample.x, tank.y - sample.y) * this.stepsPerSecond : 0;
    }
    this.steps++;
  }

  // Acumula números por fotograma. El DOM solo cambia al publicar una muestra.
  recordFrame(now, frameInterval, simulationMs, drawingMs, drew) {
    if (!this.windowStart || frameInterval > 1000) {
      this.resetWindow(now);
      return false;
    }
    this.frames++;
    if (drew) this.draws++;
    this.simulationMs += simulationMs;
    this.drawingMs += drawingMs;
    if (frameInterval <= 1000) this.longestFrameMs = Math.max(this.longestFrameMs, frameInterval);
    return now - this.windowStart >= REFRESH_MS;
  }

  show(now, { mode, paused, replay, maze, canvas, simulationStep, tanks, bullets, beams, mines, crates, particles }) {
    const windowMs = now - this.windowStart;
    const fps = (this.frames * 1000) / windowMs;
    const draws = (this.draws * 1000) / windowMs;
    const heap = performance.memory?.usedJSHeapSize;
    const ram = Number.isFinite(heap) ? (heap / MEBIBYTE).toFixed(1) + ' MiB de JS' : 'no disponible';
    const cpu = Math.min(100, (100 * (this.simulationMs + this.drawingMs)) / windowMs);
    const simulationPerStep = this.simulationMs / Math.max(1, this.steps);
    const drawingPerFrame = this.drawingMs / Math.max(1, this.draws);
    const state = replay ? (paused ? 'Repetición en pausa' : 'Repetición') : !mode ? 'Menú' : paused ? 'En pausa' : 'En partida';
    const stats = [
      `${state} · ${Math.round(fps)} FPS · ${(1000 / fps).toFixed(1)} ms`,
      `CPU del juego ${cpu.toFixed(1)}%`,
      `${replay ? 'Visor JS' : 'Dibujo JS'} ${drawingPerFrame.toFixed(2)} ms/imagen`,
      `Dibujos/s ${Math.round(draws)} · Pico ${this.longestFrameMs.toFixed(1)} ms`,

      replay ? 'Estado leído de la grabación' : `Simulación ${simulationPerStep.toFixed(2)} ms/paso`,
      `RAM estimada ${ram}`,
      `GPU ${this.renderer ?? 'consultando…'}`,
      `Lienzo ${canvas.width} × ${canvas.height} px`,
    ];
    if (mode && maze) {
      stats.push(
        `Mapa ${maze.width} × ${maze.height} · Paso ${simulationStep}`,
        `Proyectiles ${bullets} · Rayos ${beams} · Minas ${mines}`,
        `Cajas ${crates} · Partículas ${particles}`,
      );
    }
    this.paint(this.performanceText, stats.join('\n'), 'performance');
    this.paint(
      this.tankText,
      mode && maze
        ? tanks
            .map((tank) => {
              const name = tank.ai ? 'Laika' : ({ '#ff0000': 'Rojo', '#00ff00': 'Verde', '#0000ff': 'Azul' }[tank.color] ?? 'Tanque');
              const sample = this.positions[tank.id];
              const speed = replay
                ? tank.alive && tank.before
                  ? Math.hypot(tank.x - tank.before.x, tank.y - tank.before.y) * this.stepsPerSecond
                  : 0
                : !paused && tank.alive && sample?.tank === tank
                  ? (sample.speed ?? 0)
                  : 0;
              const heading = ((tank.angle % 360) + 360) % 360;
              const cellX = Math.floor(tank.x / maze.scale);
              const cellY = Math.floor(tank.y / maze.scale);
              const status = tank.alive ? (WEAPONS[tank.weapon] ?? tank.weapon) : 'Eliminado';
              const info = tank.alive && tank.recoveryInfo;
              const details = info ? [
                '\n  ' + info.label + ' · Bloqueo ' + (info.ms / 1000).toFixed(2) + ' s',
                (info.globalMines ? '  Minas en mapa ' : '  Minas cercanas ') + info.mines + ' · Rutas descartadas ' + (info.avoided ?? 0),
                '  Boost disponible ' + info.charges,
              ].join('\n') : '';
              return `${name} · ${status}\n  ${heading.toFixed(1)}° · ${speed.toFixed(1)} px/s\n  X ${tank.x.toFixed(1)}  Y ${tank.y.toFixed(1)} · celda ${cellX},${cellY}` + details;
            })
            .join('\n')
        : 'Inicia una partida para ver los tanques.',
      'tanks',
    );
    this.resetWindow(now);
  }
}
