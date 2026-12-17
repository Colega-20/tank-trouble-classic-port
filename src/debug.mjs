const REFRESH_MS = 250;
const MEBIBYTE = 1024 ** 2;
const WEAPONS = {
  bullet: 'Cañón normal', laser: 'Láser', frag: 'Fragmentación', gatling: 'Gatling',
  homing: 'Buscador', deathRay: 'Rayo de muerte', mine: 'Minas', remote: 'Misil remoto',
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

  setEnabled(enabled) {
    this.toggle.checked = enabled;
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.panel.hidden = !enabled;
    this.layout.classList.toggle('debug-visible', enabled);
    this.positions.length = 0;
    this.resetWindow(0);
    if (!enabled) return;
    this.performanceText.textContent = 'Midiendo rendimiento…';
    this.tankText.textContent = 'Esperando la primera muestra…';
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
      sample.speed = sample.tank === tank && tank.alive
        ? Math.hypot(tank.x - sample.x, tank.y - sample.y) * this.stepsPerSecond
        : 0;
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

  show(now, { mode, paused, maze, canvas, simulationStep, tanks, bullets, beams, mines, crates, particles }) {
    const windowMs = now - this.windowStart;
    const fps = this.frames * 1000 / windowMs;
    const draws = this.draws * 1000 / windowMs;
    const heap = performance.memory?.usedJSHeapSize;
    const ram = Number.isFinite(heap) ? (heap / MEBIBYTE).toFixed(1) + ' MiB de JS' : 'no disponible';
    const cpu = Math.min(100, 100 * (this.simulationMs + this.drawingMs) / windowMs);
    const simulationPerStep = this.simulationMs / Math.max(1, this.steps);
    const drawingPerFrame = this.drawingMs / Math.max(1, this.draws);
    const state = !mode ? 'Menú' : paused ? 'En pausa' : 'En partida';
    const stats = [
      `${state} · ${Math.round(fps)} FPS · ${(1000 / fps).toFixed(1)} ms`,
      `Dibujos/s ${Math.round(draws)} · Pico ${this.longestFrameMs.toFixed(1)} ms`,
      `CPU del juego ${cpu.toFixed(1)} % del tiempo`,
      `Simulación ${simulationPerStep.toFixed(2)} ms/paso`,
      `Dibujo JS ${drawingPerFrame.toFixed(2)} ms/imagen`,
      `RAM estimada ${ram}`,
      `GPU ${this.renderer ?? 'consultando…'}`,
      'Uso de GPU no disponible',
      `Lienzo ${canvas.width} × ${canvas.height} px`,
    ];
    if (mode && maze) {
      stats.push(
        `Mapa ${maze.width} × ${maze.height} · Paso ${simulationStep}`,
        `Proyectiles ${bullets} · Rayos ${beams} · Minas ${mines}`,
        `Cajas ${crates} · Partículas ${particles}`,
      );
    }
    this.performanceText.textContent = stats.join('\n');
    this.tankText.textContent = mode && maze ? tanks.map((tank) => {
      const name = tank.ai ? 'Laika' : ['Rojo', 'Verde', 'Azul'][tank.id] ?? 'Tanque';
      const sample = this.positions[tank.id];
      const speed = !paused && tank.alive && sample?.tank === tank ? sample.speed ?? 0 : 0;
      const heading = (tank.angle % 360 + 360) % 360;
      const cellX = Math.floor(tank.x / maze.scale);
      const cellY = Math.floor(tank.y / maze.scale);
      const status = tank.alive ? WEAPONS[tank.weapon] ?? tank.weapon : 'Eliminado';
      return `${name} · ${status}\n  ${heading.toFixed(1)}° · ${speed.toFixed(1)} px/s\n  X ${tank.x.toFixed(1)}  Y ${tank.y.toFixed(1)} · celda ${cellX},${cellY}`;
    }).join('\n') : 'Inicia una partida para ver los tanques.';
    this.resetWindow(now);
  }
}
