import { clamp } from './geometry.mjs';
import { indexWalls } from './collision.mjs';

// El proveedor se consulta en cada operación: la ronda y el visor reemplazan el mapa.
export function createMazeTools(getMaze, randomInt) {
  const BOARD_AREA_WIDTH = 692;
  const BOARD_AREA_HEIGHT = 480;
  const HUD_RESERVED_HEIGHT = 80;

  // Convierte distancias calibradas para celdas de 50 píxeles a la escala actual del mapa.
  function worldScale() {
    return getMaze().scale / 50;
  }
  function center(cell) {
    const maze = getMaze();
    return { x: (cell.x + 0.5) * maze.scale, y: (cell.y + 0.5) * maze.scale };
  }
  function cell(p) {
    const maze = getMaze();
    return { x: clamp(Math.floor(p.x / maze.scale), 0, maze.width - 1), y: clamp(Math.floor(p.y / maze.scale), 0, maze.height - 1) };
  }

  // Cada celda guarda su muro inferior en la posición 1 y el izquierdo en la posición 2.
  // Generación y representaciones del mapa

  function createMaze(xsize, ysize) {
    const randomGrid = Array.from({ length: xsize + 1 }, () => Array.from({ length: ysize + 1 }, () => randomInt(4)));
    const result = Array.from({ length: xsize }, (_, x) =>
      Array.from({ length: ysize }, (_, y) => {
        const bottom = randomGrid[x][y + 1] === 2 || randomGrid[x + 1][y + 1] === 0;
        const left = randomGrid[x][y] === 1 || randomGrid[x][y + 1] === 3;
        return [1, bottom ? 1 : 0, left ? 1 : 0];
      }),
    );
    return result;
  }

  function calcReachable(grid, startX, startY) {
    const visited = new Set();
    const stack = [{ x: startX, y: startY }];
    const cells = [];
    const key = (x, y) => `${x},${y}`;
    while (stack.length) {
      const p = stack.pop();
      if (p.x < 0 || p.y < 0 || p.x >= grid.length || p.y >= grid[0].length || visited.has(key(p.x, p.y))) continue;
      visited.add(key(p.x, p.y));
      cells.push(p);
      if (grid[p.x][p.y][2] === 0) stack.push({ x: p.x - 1, y: p.y });
      if (p.x < grid.length - 1 && grid[p.x + 1][p.y][2] === 0) stack.push({ x: p.x + 1, y: p.y });
      if (p.y > 0 && grid[p.x][p.y - 1][1] === 0) stack.push({ x: p.x, y: p.y - 1 });
      if (grid[p.x][p.y][1] === 0) stack.push({ x: p.x, y: p.y + 1 });
    }
    return cells;
  }

  // Construye las tres representaciones del mapa a partir de la misma cuadrícula.
  function buildBoard(grid, width, height, reachable) {
    const scale = Math.min((BOARD_AREA_HEIGHT - HUD_RESERVED_HEIGHT) / (height + 0.125), BOARD_AREA_WIDTH / (width + 0.125));
    const h = Math.floor(scale / 16),
      w = Math.floor(width * scale),
      b = Math.floor(height * scale);
    const ox = 11 + h + Math.floor((692 - Math.min(w + 2 * h + 2, 692)) / 2),
      oy = 7 + h;
    // walls contiene rectángulos para el contacto del tanque. mask permite consultar puntos para los proyectiles.
    const walls = [],
      stride = w + 1,
      mask = new Uint8Array(stride * (b + 1));
    function wall(x, y, X, Y) {
      const l = Math.floor(x * scale) - h,
        r = Math.floor(X * scale) + h;
      const top = Math.floor(y * scale) - h,
        bot = Math.floor(Y * scale) + h;
      walls.push([l, top, r - l, bot - top]);
      for (let j = Math.max(0, top); j < Math.min(bot, b); j++) mask.fill(1, j * stride + Math.max(l, 0), j * stride + Math.min(w, r));
    }
    wall(0, 0, width, 0);
    wall(0, height, width, height);
    wall(0, 0, 0, height);
    wall(width, 0, width, height);
    // Una cara continua no tiene extremos en las juntas entre celdas.
    for (let row = 1; row < height; row++) {
      for (let x = 0; x < width; ) {
        const startX = x;
        while (x < width && grid[x][row - 1][1]) x++;
        if (x > startX) wall(startX, row, x, row);
        else x++;
      }
    }
    for (let column = 1; column < width; column++) {
      for (let y = 0; y < height; ) {
        const startY = y;
        while (y < height && grid[column][y][2]) y++;
        if (y > startY) wall(column, startY, column, y);
        else y++;
      }
    }
    const wallPath = new Path2D();
    for (const wall of walls) wallPath.rect(...wall);
    return {
      grid,
      width,
      height,
      scale,
      h,
      w,
      b,
      ox,
      oy,
      walls,
      wallIndex: indexWalls(walls, scale, b),
      wallPath,
      reachable,
      mask,
      stride,
      hulls: new Map(),
    };
  }

  function pointOnWall(x, y) {
    const maze = getMaze();
    return x < 0 || y < 0 || x >= maze.w || y >= maze.b || maze.mask[Math.floor(y) * maze.stride + Math.floor(x)] === 1;
  }
  // Laika y el misil buscador comparten la búsqueda de rutas por celdas.
  function findPath(start, goal, avoid = null) {
    const maze = getMaze();
    const blockedCells = avoid && !(avoid instanceof Set) ? new Set([`${avoid.x},${avoid.y}`]) : avoid;
    const q = [start],
      seen = new Map([[`${start.x},${start.y}`, null]]);
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      if (p.x === goal.x && p.y === goal.y) break;
      for (const [dx, dy] of dirs) {
        const x = p.x + dx,
          y = p.y + dy;
        if (x < 0 || y < 0 || x >= maze.width || y >= maze.height) continue;
        const blocked = dx === -1 ? maze.grid[p.x][p.y][2] : dx === 1 ? maze.grid[x][y][2] : dy === -1 ? maze.grid[p.x][p.y - 1][1] : maze.grid[p.x][p.y][1];
        const id = `${x},${y}`;
        if (!blocked && !blockedCells?.has(id) && !seen.has(id)) {
          seen.set(id, p);
          q.push({ x, y });
        }
      }
    }
    let node = goal,
      path = [];
    while (node && seen.has(`${node.x},${node.y}`)) {
      path.unshift(node);
      node = seen.get(`${node.x},${node.y}`);
    }
    return path.length ? path : [start];
  }

  return { worldScale, center, cell, createMaze, calcReachable, buildBoard, pointOnWall, findPath };
}
