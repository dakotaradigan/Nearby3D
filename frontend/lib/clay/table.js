// The table the clay stands on: stop-motion timing, hands that spin and press, and drawing only when something moves.
import { Color, Raycaster, Vector2 } from 'three';
import { ClayStage } from './stage.js';

const FPS = 12, // clay moves in small steps, the camera glides
  PACE = 3.2, // the show is timed for a slow hand (see STAGES in stage.js) and plays this much faster: a place stands in about 2 seconds
  SHOW_FPS = 24; // its steps are finer, because it goes by so fast
const ease = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));
/** How high the camera stands at first. From lower, a tower looks tall, and the front of a home shows below its roof. */
const eye = (m) => (m.top > 1.8 ? 0.25 : m.info.look?.type === 'house' ? 0.3 : 0.42);

/**
 * @param canvas fills its parent
 * @param animate false shows each place at once, with no sculpting and no drift
 * @param zoom true gives the canvas every gesture. By default a page still scrolls when a finger or a wheel moves up and down
 * @param margin pixels to keep free around the clay: { top, right, bottom, left }
 * @param coarse 1 or 2 starts with fewer pixels
 * @param onSettled called when a place is sculpted and can be pressed
 * @param onLost called when somebody looks, but this table can't draw any more: the browser took the 3D graphics away, or drawing failed
 */
export function createTable(canvas, { animate = true, zoom: grab = false, margin = {}, coarse = 0, onSettled = () => {}, onLost = () => {} } = {}) {
  const calm = !animate || matchMedia('(prefers-reduced-motion:reduce)').matches,
    stage = new ClayStage(canvas),
    U = stage.U,
    listeners = new AbortController(),
    signal = listeners.signal,
    down = new Map(),
    paperFrom = new Color('#e8a838'),
    paperTo = new Color('#e8a838'),
    cream = new Color('#ffe9c9'),
    hide = (v) => (stage.mesh.visible = stage.dmesh.visible = !v);
  let phase = 'lump', // lump: a ball of clay waits. gone: the old place turns into a ball. sculpt: the new one takes shape. done
    t0 = performance.now(),
    shown = null,
    coming = null,
    waiting = false, // the next place is still being molded
    warming = null,
    skip = 0, // seconds of the show that a new version of the same place leaves out
    blend = null,
    poke = null,
    dents = 0,
    spin = 0,
    moved = 0,
    pinch = 0,
    touched = false,
    restAt = 0,
    rest = 0.42,
    lastStep = -1,
    last = 0,
    slow = [],
    seen = true,
    lost = false,
    dirty = true,
    frame = 0,
    over = false;
  U.uPaper.value.copy(paperTo);
  stage.ballU.value.set('#c96f4a');
  hide(true);

  // ---------- size ----------
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    stage.resize(w, h, Math.min(devicePixelRatio || 1, 2) * [1, 0.8, 0.62][coarse], margin);
    dirty = true;
    wake();
  }
  const sizes = new ResizeObserver(resize);
  sizes.observe(canvas);

  // ---------- hands: one finger spins, two fingers zoom, a tap leaves a thumb dent ----------
  const on = (type, run, options) => canvas.addEventListener(type, (e) => (run(e), wake()), { signal, ...options });
  const tilt = (d) => (stage.pitch = Math.min(1.25, Math.max(0.08, stage.pitch + d)));
  const height = (y) => 0.5 - (y - canvas.getBoundingClientRect().top) / stage.h;
  // toward the fingers, so a tall place can be seen up close at any height
  function zoom(k, y = 0) {
    const z = Math.min(1.15, Math.max(stage.top > 1.4 ? 0.3 : 0.42, stage.zoom * k));
    stage.look = (stage.look || 0) + y * stage.span() * (1 - z / stage.zoom);
    stage.zoom = z;
    touched = dirty = true;
  }
  const turn = (yaw, pitch) => {
    stage.yaw += yaw;
    tilt(pitch);
    touched = dirty = true;
  };
  canvas.style.touchAction = grab ? 'none' : 'pan-y';
  on('pointerdown', (e) => {
    if (e.button) return;
    canvas.setPointerCapture(e.pointerId);
    if (!down.size) moved = 0;
    down.set(e.pointerId, [e.clientX, e.clientY]);
    pinch = spin = 0;
  });
  on('pointermove', (e) => {
    const a = down.get(e.pointerId);
    if (!a) return;
    const dx = e.clientX - a[0],
      dy = e.clientY - a[1];
    down.set(e.pointerId, [e.clientX, e.clientY]);
    if (down.size === 2) {
      const [p, q] = [...down.values()],
        d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (pinch) zoom(pinch / d, height((p[1] + q[1]) / 2));
      pinch = d;
      moved = 99;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 6) return;
    spin = dx * 0.009;
    turn(spin, dy * 0.005);
  });
  const lift = (e) => {
    const held = down.delete(e.pointerId);
    pinch = 0;
    if (e.type === 'pointerup' && held && moved < 6 && phase === 'done') press(e.clientX, e.clientY);
  };
  on('pointerup', lift);
  on('pointercancel', lift);
  on(
    'wheel',
    (e) => {
      if (!grab && !e.ctrlKey) return; // ctrl is how a browser reports a pinch on a trackpad
      e.preventDefault();
      zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), height(e.clientY));
    },
    { passive: false },
  );
  on('keydown', (e) => {
    const step = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
    if (step) turn(...step);
    else if (e.key === '+' || e.key === '=') zoom(0.9);
    else if (e.key === '-') zoom(1.1);
    else return;
    e.preventDefault();
  });
  const ray = new Raycaster(),
    at = new Vector2();
  function press(x, y) {
    const box = canvas.getBoundingClientRect();
    at.set(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
    ray.setFromCamera(at, stage.cam);
    const hit = ray.intersectObject(stage.mesh, false)[0];
    if (!hit) return;
    const inverse = stage.mesh.matrixWorld.clone().invert();
    touched = true;
    poke = { i: dents++ % 8, t: performance.now() };
    U.uPoke.value[poke.i].set(...hit.point.applyMatrix4(inverse), 0.01);
    U.uPokeDir.value[poke.i].copy(ray.ray.direction).transformDirection(inverse);
  }

  // ---------- the scene ----------
  function settle() {
    phase = 'done';
    stage.ball.visible = false;
    U.uTime.value = 99;
    U.uSlab.value = 1;
    U.uBoil.value = 0;
    restAt = performance.now();
    dirty = true;
    queueMicrotask(onSettled); // a fault in the app's own code is not a fault of the drawing
  }
  function place(m, again) {
    if (shown !== m) shown?.dispose();
    shown = m;
    stage.set(m);
    stage.ballU.value.set(m.info.base);
    hide(false);
    poke = warming = null;
    U.uPoke.value.forEach((p) => (p.w = 0));
    spin = 0;
    skip = again ? m.walls : 0;
    t0 = performance.now();
    if (!again) {
      stage.zoom = 1;
      stage.look = 0;
      stage.blur = m.info.place.blur;
      stage.pitch = rest = eye(m);
      stage.yaw = 0;
      touched = false;
    }
    if (calm) return settle();
    phase = 'sculpt';
    U.uTime.value = skip;
    U.uSlab.value = again ? 1 : 0.3;
    dirty = true;
  }
  function step(ms) {
    const now = performance.now(),
      dt = Math.min(0.05, (ms - last) / 1e3),
      t = ((now - t0) / 1e3) * PACE, // the time in the show
      beat = Math.floor((now / 1e3) * FPS),
      tick = beat !== lastStep,
      st = (Math.floor(((now - t0) / 1e3) * SHOW_FPS) / SHOW_FPS) * PACE;
    lastStep = beat;
    if (phase === 'sculpt') {
      // a slow phone gets fewer pixels, not fewer frames
      slow.push(ms - last);
      if (slow.length > 45) {
        const typical = slow.sort((a, b) => a - b)[30];
        slow = [];
        if (typical > 30 && coarse < 2) {
          coarse++;
          resize();
        }
      }
    }
    last = ms;
    if (blend !== null) {
      const k = ease((now - blend) / 500);
      U.uPaper.value.copy(paperFrom).lerp(paperTo, k);
      if (k < 1) U.uPaper.value.lerp(cream, Math.sin(k * Math.PI) * 0.6);
      else blend = null;
      dirty = true;
    }
    if (phase === 'gone') {
      U.uGone.value = Math.min(1, st / 0.42);
      U.uSlab.value = 1 - 0.7 * ease(st / 0.42);
      if (tick) U.uBoil.value = beat % 64;
      stage.yaw += dt * PACE * 3 * Math.max(0, 1 - t * 2);
      dirty = true;
      if (t > 0.5) {
        phase = 'lump';
        hide(true);
        U.uGone.value = 0;
      }
    } else if (phase === 'lump') {
      stage.ball.visible = true;
      U.uSlab.value = 0.3;
      if (tick || dirty) {
        U.uBoil.value = calm ? 0 : beat % 64;
        U.uBall.value.set(0.37, calm ? 1 : 1 + Math.sin(beat * 0.9) * 0.07, 0);
        dirty = true;
      }
      if (coming && !waiting) {
        place(coming);
        coming = null;
      }
    } else if (phase === 'sculpt' && skip) {
      U.uTime.value = skip + st;
      if (tick) U.uBoil.value = beat % 64;
      stage.ball.visible = false;
      dirty = true;
      if (skip + t > shown.seconds) settle();
    } else if (phase === 'sculpt') {
      U.uTime.value = st;
      if (tick) U.uBoil.value = beat % 64;
      let y,
        up = 0,
        r = 0.37;
      if (st < 0.25) {
        y = 1 + st * 1.3;
        up = st * 0.9;
      } else if (st < 0.42) {
        y = 1.25 - (st - 0.25) * 2;
        up = 0.22 - (st - 0.25) * 1.3;
      } else {
        const f = ease((st - 0.42) / 0.3);
        y = 0.92 * (1 - f) + 0.1 * f;
        r = 0.37 - 0.08 * f;
      }
      U.uBall.value.set(r, y, Math.max(0, up));
      stage.ball.visible = st < 0.86;
      U.uSlab.value = st < 0.42 ? 0.3 : 0.3 + 0.7 * ease((st - 0.42) / 0.45);
      if (!touched) {
        const e = 1 - (1 - Math.min(1, t / shown.seconds)) ** 3;
        stage.yaw = -1.1 * (1 - e);
        stage.pitch = rest - 0.12 + 0.12 * e;
        stage.zoom = 1.06 - 0.06 * e;
      }
      dirty = true;
      if (t > shown.seconds) settle();
    } else if (drifts() && tick) {
      const s = (now - restAt) / 1e3;
      stage.yaw = Math.sin(s * 0.55) * 0.42 * ease(s / 2) * ease((45 - s) / 3);
      U.uBoil.value = (beat >> 1) % 4;
      dirty = true;
    }
    if (warming && tick) {
      if (warming.m === shown) {
        const done = calm || ++warming.n > 6;
        stage.relight(shown, warming.light, done ? 1 : 0.4);
        if (done) warming = null;
        dirty = true;
      } else if (warming.m !== coming) warming = null;
    }
    if (!down.size && Math.abs(spin) > 2e-4) {
      stage.yaw += spin;
      spin *= Math.exp(-dt * 3.2);
      dirty = true;
    } else if (!down.size) spin = 0;
    if (poke) {
      const s = Math.floor(((now - poke.t) / 1e3) * 24) / 24;
      U.uPoke.value[poke.i].w = s < 0.1 ? 0.1 + s * 9 : 0.55 + 0.45 * Math.exp(-(s - 0.1) * 6) * Math.cos((s - 0.1) * 16);
      if (s > 1) poke = null;
      dirty = true;
    }
    if (dirty && stage.rt) {
      dirty = false;
      stage.render();
    }
  }
  // a finished place sways a little until someone touches it
  const drifts = () => phase === 'done' && !touched && !calm && performance.now() - restAt < 45e3;
  const busy = () =>
    dirty ||
    phase === 'gone' ||
    phase === 'sculpt' ||
    (phase === 'lump' && (!calm || (coming && !waiting))) ||
    blend !== null ||
    warming ||
    poke ||
    spin ||
    drifts();

  // ---------- draw only while there is something to see ----------
  function wake() {
    seen ||= inView(); // the observer answers late, and on a phone perhaps never
    if (frame || over || !seen) return;
    last = performance.now();
    frame = requestAnimationFrame(loop);
  }
  function loop(ms) {
    frame = 0;
    let trouble;
    try {
      if (!isLost()) step(ms);
    } catch (e) {
      lost = true;
      trouble = e;
    }
    if (lost) return onLost(trouble);
    // `step` can have asked for a frame already. Two loops at once would make a slow phone slower
    if (busy() && !frame && !over && seen) frame = requestAnimationFrame(loop); // a hidden page gets no frames
  }
  const inView = () => {
    const { width, height, top, right, bottom, left } = canvas.getBoundingClientRect();
    return width > 0 && height > 0 && bottom > 0 && right > 0 && top < innerHeight && left < innerWidth;
  };
  // do not wait for a frame that was asked for before the page or the canvas went away: it may never come
  const restart = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    wake();
  };
  const look = () => {
    if (!seen || document.hidden) stage.rest();
    restart();
  };
  // several changes can come at once, and only the last one counts
  const eyes = new IntersectionObserver((changes) => ((seen = changes.at(-1).isIntersecting), look()));
  eyes.observe(canvas);
  document.addEventListener('visibilitychange', look, { signal });
  // once is enough: a canvas that the browser gives back is empty, so a new one is as good
  const isLost = () => (lost ||= stage.lost);
  canvas.addEventListener('webglcontextlost', () => ((lost = true), wake()), { signal });
  resize();

  return {
    /** Take the old place off the table and warm up a new ball of clay. */
    scoop({ paper, base } = {}) {
      waiting = true;
      if (warming) stage.relight(warming.m, warming.light, 1); // it may come back
      warming = null;
      if (paper) {
        paperFrom.copy(U.uPaper.value);
        paperTo.set(paper);
        blend = performance.now();
      }
      if (shown && phase !== 'lump' && phase !== 'gone') {
        phase = calm ? 'lump' : 'gone';
        if (calm) hide(true);
        t0 = performance.now();
      } else if (phase === 'lump' && base) stage.ballU.value.set(base);
      restart();
    },
    /** Sculpt `m` as soon as the ball of clay is ready. `again`: the same place with another look, so only the building is worked again. */
    show(m, again) {
      if (over) return m.dispose();
      if (coming && coming !== shown && coming !== m) coming.dispose();
      coming = m;
      waiting = false;
      paperFrom.copy(U.uPaper.value);
      paperTo.set(m.info.paper);
      if (!again || !paperFrom.equals(paperTo)) blend = performance.now();
      if (again && shown && (phase === 'done' || phase === 'sculpt')) {
        place(m, true);
        coming = null;
      } else if (!shown) stage.ballU.value.set(m.info.base);
      else if (phase === 'done' || phase === 'sculpt') {
        phase = calm ? 'lump' : 'gone';
        t0 = performance.now();
      }
      restart();
    },
    /** Let the soft light sink in. It is ready a little later than the shape. */
    warm(m, light) {
      if (phase === 'sculpt' || phase === 'done' || calm) warming = { m, light, n: 0 };
      else stage.relight(m, light, 1); // nobody has seen it yet
      wake();
    },
    turn: (yaw, pitch) => (turn(yaw, pitch), wake()),
    setMargin(next) {
      margin = { ...margin, ...next };
      resize();
    },
    /** Did the browser take the 3D graphics away? */
    get lost() {
      return isLost();
    },
    /** The last place that was put on the table. */
    get shown() {
      return coming || shown;
    },
    /** A still of the finished place, in any size. */
    image({ width = 1200, height = 1200, type = 'image/png', quality } = {}) {
      const m = coming || shown;
      if (warming?.m === m) stage.relight(m, warming.light, 1);
      if (!m) return Promise.reject(new Error('There is no clay to photograph yet.'));
      const keep = { yaw: stage.yaw, pitch: stage.pitch, zoom: stage.zoom, look: stage.look },
        uniforms = ['uTime', 'uGone', 'uSlab', 'uBoil'].map((k) => [U[k], U[k].value]),
        paper = U.uPaper.value.clone(),
        ball = stage.ball.visible,
        visible = stage.mesh.visible,
        size = [stage.w, stage.h, stage.dpr, margin];
      if (m !== stage.memento) stage.set(m);
      hide(false);
      stage.ball.visible = false;
      U.uTime.value = 99;
      U.uSlab.value = 1;
      U.uGone.value = U.uBoil.value = 0;
      U.uPaper.value.set(m.info.paper);
      if (phase !== 'done') Object.assign(stage, { yaw: 0, pitch: eye(m), zoom: 1, look: 0 });
      stage.resize(width, height, 1);
      stage.render();
      const blob = new Promise((ok, no) =>
        canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made.'))), type, quality),
      );
      // put everything back before the browser draws again
      if (shown && m !== shown) stage.set(shown);
      hide(!visible);
      Object.assign(stage, keep);
      stage.ball.visible = ball;
      uniforms.forEach(([u, v]) => (u.value = v));
      U.uPaper.value.copy(paper);
      if (size[0]) {
        stage.resize(...size);
        stage.render();
      }
      return blob;
    },
    dispose() {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      listeners.abort();
      sizes.disconnect();
      eyes.disconnect();
      if (coming && coming !== shown) coming.dispose();
      stage.dispose();
    },
  };
}
