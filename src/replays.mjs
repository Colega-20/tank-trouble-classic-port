import { isBabyLaika } from './tank-colors.mjs';

const LIMIT = 10;
export const REPLAY_CHUNK_SIZE = 125;
const FORMAT = 1;

let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('tank-trouble-replays', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
      request.result.createObjectStore('recordings');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        database = undefined;
      };
      resolve(db);
    };
  }).catch((error) => {
    database = undefined;
    throw error;
  });
  return database;
}

async function read(store, query) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = query(db.transaction(store).objectStore(store));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listReplays() {
  const entries = await read('history', (store) => store.getAll());
  return entries.reverse();
}

export async function loadReplay(id) {
  const replay = await read('recordings', (store) => store.get(id));
  if (!replay || replay.format !== FORMAT) throw new Error('Formato de repetición no disponible.');
  return replay;
}

async function saveReplay(info, replay) {
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = db.transaction(['history', 'recordings'], 'readwrite');
    const history = transaction.objectStore('history');
    const recordings = transaction.objectStore('recordings');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
    const entry = history.add(info);
    entry.onsuccess = () => recordings.add(replay, entry.result);
    const keys = history.getAllKeys();
    keys.onsuccess = () => {
      for (const id of keys.result.slice(0, Math.max(0, keys.result.length - LIMIT))) {
        history.delete(id);
        recordings.delete(id);
      }
    };
  });
}

async function compress(frames) {
  const json = new Blob(['[', frames.join(','), ']'], { type: 'application/json' });
  if (typeof CompressionStream !== 'function' || typeof DecompressionStream !== 'function') return json;
  return new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

export async function readReplayChunk(blob) {
  if (blob.type === 'application/json') return JSON.parse(await blob.text());
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

function collectMarkers(markers, frame, previous, index) {
  if (!previous) return;
  if (frame.map !== previous.map) {
    markers.push({ index, kinds: ['map'] });
    return;
  }
  const kinds = frame.tanks
    .filter((tank) => !tank.alive && previous.tanks.some((prior) => prior.id === tank.id && prior.alive))
    .map((tank) => {
      if (tank.ai) return isBabyLaika(tank) ? 'laika-baby' : 'laika';
      return ({ '#00ff00': 'green', '#ff0000': 'red', '#0000ff': 'blue' })[tank.color];
    })
    .filter(Boolean);
  if (kinds.length) markers.push({ index, kinds });
}

// Las repeticiones anteriores al índice de eventos se leen un bloque a la vez.
export async function getReplayMarkers(replay, isCurrent) {
  if (replay.markers) {
    // Los índices antiguos usaban la misma marca para todas las dificultades.
    if (replay.laikaDifficulty === undefined && replay.markers.some((event) => event.kinds.includes('laika'))) {
      const [first] = await readReplayChunk(replay.chunks[0]);
      if (first?.tanks.some(isBabyLaika)) {
        return replay.markers.map(({ index, kinds }) => ({
          index,
          kinds: kinds.map((kind) => kind === 'laika' ? 'laika-baby' : kind),
        }));
      }
    }
    return replay.markers;
  }
  const markers = [];
  let previous;
  let index = 0;
  for (const blob of replay.chunks) {
    if (!isCurrent()) break;
    for (const frame of await readReplayChunk(blob)) {
      collectMarkers(markers, frame, previous, index++);
      previous = frame;
    }
  }
  return markers;
}

export function createRecording(mode, humans, stepMs, laikaDifficulty) {
  const startedAt = Date.now();
  const maps = [];
  const chunks = [];
  let frames = [];
  const markers = [];
  let previous;
  let frameCount = 0;

  function flush() {
    // Se serializa cada paso en vivo. El bloque puede comprimirse sin retener entidades del juego.
    chunks.push(compress(frames).then((blob) => ({ blob }), (error) => ({ error })));
    frames = [];
  }

  return {
    addMap(grid) {
      return maps.push(grid) - 1;
    },
    addFrame(frame) {
      collectMarkers(markers, frame, previous, frameCount);
      previous = { map: frame.map, tanks: frame.tanks };
      frames.push(JSON.stringify(frame));
      frameCount++;
      if (frames.length === REPLAY_CHUNK_SIZE) flush();
    },
    async save() {
      if (frameCount < 2) return;
      if (frames.length) flush();
      const results = await Promise.all(chunks);
      const failed = results.find((result) => result.error);
      if (failed) throw failed.error;
      await saveReplay(
        { mode, humans, startedAt, durationMs: (frameCount - 1) * stepMs },
        { format: FORMAT, mode, laikaDifficulty, stepMs, frameCount, maps, markers, chunks: results.map((result) => result.blob) },
      );
    },
  };
}
