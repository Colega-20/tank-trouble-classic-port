import { listReplays, loadReplay, getReplayMarkers, readReplayChunk, REPLAY_CHUNK_SIZE } from './replays.mjs';

function timeLabel(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export function createReplayPlayer({ begin, end, showFrame, draw, stopAudio }) {
  const history = document.querySelector('#replay-history');
  const list = history.querySelector('ol');
  const message = history.querySelector('[role="status"]');
  const toolbar = document.querySelector('#replay-player');
  const toggle = toolbar.querySelector('#replay-toggle');
  const position = toolbar.querySelector('input');
  const markers = toolbar.querySelector('.replay-markers');
  const speed = toolbar.querySelector('select');
  const clock = toolbar.querySelector('output');
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
  let state;
  let selection = 0;
  let listing = 0;

  async function open(pendingSave) {
    const attempt = ++listing;
    list.replaceChildren();
    message.textContent = 'Cargando historial…';
    history.showModal();
    try {
      const saved = await pendingSave;
      const entries = await listReplays();
      if (!history.open || attempt !== listing) return;
      message.textContent = saved === false ? 'No se pudo guardar la última partida.' : '';
      if (!entries.length && saved !== false) message.textContent = 'Todavía no hay partidas guardadas. Activa la grabación en Opciones.';
      for (const entry of entries) {
        const row = list.appendChild(document.createElement('li'));
        const button = row.appendChild(document.createElement('button'));
        const mode = entry.mode === 1 ? 'Contra Laika · ' + entry.humans + (entry.humans === 1 ? ' persona' : ' personas')
          : entry.humans + ' jugadores';
        button.type = 'button';
        button.textContent = mode + ' · ' + dates.format(entry.startedAt) + ' · ' + timeLabel(entry.durationMs);
        button.onclick = () => play(entry.id, button);
      }
    } catch {
      if (history.open && attempt === listing) message.textContent = 'El almacenamiento de repeticiones no está disponible.';
    }
  }

  function chunk(session, index) {
    const number = Math.floor(index / REPLAY_CHUNK_SIZE);
    if (!session.chunks.has(number)) {
      const entry = {};
      entry.ready = readReplayChunk(session.replay.chunks[number]).then((frames) => {
        entry.frames = frames;
      }, (error) => {
        entry.error = error;
      });
      session.chunks.set(number, entry);
    }
    return session.chunks.get(number);
  }

  async function showMarkers(session) {
    markers.replaceChildren();
    const events = await getReplayMarkers(session.replay, () => state === session);
    if (state !== session) return;
    const fragment = document.createDocumentFragment();
    for (const { index, kinds } of events) {
      const group = document.createElement('span');
      group.className = 'replay-marker-group';
      group.style.left = (index / (session.replay.frameCount - 1)) * 100 + '%';
      for (const kind of kinds) {
        const mark = group.appendChild(document.createElement('i'));
        mark.dataset.kind = kind;
      }
      fragment.append(group);
    }
    markers.replaceChildren(fragment);
  }

  function updateProgress() {
    const percentage = position.max > 0 ? (position.valueAsNumber / Number(position.max)) * 100 : 0;
    position.style.setProperty('--replay-progress', percentage + '%');
  }

  function updatePosition() {
    const duration = position.max * state.replay.stepMs;
    const elapsed = state.index * state.replay.stepMs;
    const label = timeLabel(elapsed) + ' / ' + timeLabel(duration);
    position.value = state.index;
    updateProgress();
    position.setAttribute('aria-valuetext', label);
    clock.value = label;
  }

  function show(index, forward) {
    const entry = chunk(state, index);
    const number = Math.floor(index / REPLAY_CHUNK_SIZE);
    state.index = index;
    const history = offset => {
      const n = index - offset;
      if (n < 0) return;
      return state.chunks.get(Math.floor(n / REPLAY_CHUNK_SIZE))?.frames?.[n % REPLAY_CHUNK_SIZE];
    };
    showFrame(entry.frames[index % REPLAY_CHUNK_SIZE], forward, Number(speed.value), history);
    const next = (number + 1) * REPLAY_CHUNK_SIZE;
    if (next < state.replay.frameCount) chunk(state, next);
    for (const key of state.chunks.keys()) {
      if (Math.abs(key - number) > 1) state.chunks.delete(key);
    }
  }

  function pause() {
    if (!state) return;
    state.playing = false;
    toggle.textContent = 'Reproducir';
    stopAudio();
    draw(1);
  }

  function resume() {
    state.playing = true;
    toggle.textContent = 'Pausar';
  }

  async function play(id, button) {
    const attempt = ++selection;
    message.textContent = 'Cargando repetición…';
    try {
      const replay = await loadReplay(id);
      const session = { replay, index: 0, elapsed: 0, chunks: new Map(), seeking: null };
      const first = chunk(session, 0);
      await first.ready;
      if (first.error) throw first.error;
      if (!history.open || selection !== attempt) return;
      state = session;
      begin(replay);
      history.close();
      toolbar.hidden = false;
      position.max = replay.frameCount - 1;
      showMarkers(session).catch(() => {});
      speed.value = 1;
      show(0, false);
      updatePosition();
      draw(1);
      resume();
      toggle.focus();
    } catch {
      if (state && attempt === selection) close();
      if (history.open && attempt === selection) {
        message.textContent = 'No se pudo abrir esta repetición.';
        button.focus();
      }
    }
  }

  function close() {
    if (!state) return;
    state = undefined;
    toolbar.hidden = true;
    end();
    document.querySelector('#open-replays').focus();
  }

  function playbackError() {
    close();
    open().then(() => {
      if (history.open) message.textContent = 'No se pudo leer un tramo de la repetición.';
    });
  }

  async function seek(index) {
    const session = state;
    const request = { index };
    session.seeking = request;
    const entry = chunk(session, index);
    stopAudio();
    await entry.ready;
    if (index >= REPLAY_CHUNK_SIZE && index % REPLAY_CHUNK_SIZE < 50 &&
        entry.frames && !entry.frames[index % REPLAY_CHUNK_SIZE].rayStrikes) {
      await chunk(session, index - index % REPLAY_CHUNK_SIZE - 1).ready;
    }
    if (state !== session || request !== session.seeking) return;
    if (entry.error) {
      playbackError();
      return;
    }
    session.seeking = null;
    session.elapsed = index * session.replay.stepMs;
    show(index, false);
    updatePosition();
    draw(1);
  }

  function skip(seconds) {
    const index = state.seeking?.index ?? state.index;
    const frame = index + Math.round(seconds * 1000 / state.replay.stepMs);
    seek(Math.max(0, Math.min(state.replay.frameCount - 1, frame)));
  }

  function advance(delta) {
    if (!state.playing || state.seeking) return;
    const { stepMs, frameCount } = state.replay;
    const last = frameCount - 1;
    const elapsed = state.elapsed + Math.min(delta, 3 * stepMs) * Number(speed.value);
    const target = Math.min(last, Math.floor(elapsed / stepMs));
    while (state.index < target) {
      const next = state.index + 1;
      const entry = chunk(state, next);
      if (entry.error) {
        playbackError();
        return;
      }
      if (!entry.frames) {
        state.elapsed = state.index * stepMs;
        updatePosition();
        draw(1);
        return true;
      }
      show(next, true);
    }
    state.elapsed = elapsed;
    updatePosition();
    if (state.index === last) {
      state.playing = false;
      toggle.textContent = 'Reproducir';
      stopAudio();
      draw(1);
      return true;
    }
    draw(state.index < 1 ? 1 : elapsed / stepMs - state.index);
    return true;
  }

  toggle.onclick = async () => {
    if (state.playing) pause();
    else {
      const session = state;
      if (state.index === Number(position.max)) await seek(0);
      if (state === session) resume();
    }
  };
  position.oninput = () => {
    updateProgress();
    seek(position.valueAsNumber);
  };
  toolbar.querySelector('#replay-exit').onclick = close;
  history.addEventListener('close', () => selection++);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  return { open, close, advance, skip, get active() { return !!state; }, get paused() { return !state?.playing; }, get historyOpen() { return history.open; } };
}
