const states = {
  working: { name: 'Working', color: '#60efd7', rgb: '77,245,223' },
  blocked: { name: 'Waiting', color: '#ffb15c', rgb: '255,158,68' },
  error: { name: 'Error', color: '#ff7877', rgb: '255,82,81' },
  idle: { name: 'Idle', color: '#a3aeff', rgb: '144,159,255' },
  done: { name: 'Done', color: '#ccdae4', rgb: '206,229,247' },
  unknown: { name: 'Unknown', color: '#9096a1', rgb: '140,149,171' },
};
const slots = [
  [0.86, 143],
  [0.86, 30],
  [1, 221],
  [0.86, 308],
  [0.64, 246],
  [0.64, 69],
  [1, 191],
  [1, 7],
  [1, 98],
  [0.64, 329],
  [0.64, 198],
  [1, 271],
  [0.64, 18],
  [0.64, 135],
];
const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const smooth = (x) => x * x * (3 - 2 * x);

function place(i, count) {
  if (count <= slots.length) {
    return slots[i];
  }

  const lanes = Math.ceil(Math.sqrt(count * 0.62));

  return [0.57 + (0.45 * (i % lanes)) / (lanes - 1), i * 137.508];
}

function ellipse(ctx, x, y, a, b, rotation, color, thickness = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.beginPath();
  ctx.ellipse(x, y, a, b, rotation, 0, TAU);
  ctx.stroke();
}

function point(x, y, rx, ry, theta, angle) {
  const a = rx * Math.cos(theta);
  const b = ry * Math.sin(theta);

  return {
    x: x + a * Math.cos(angle) + b * Math.sin(angle),
    y: y + b * Math.cos(angle) - a * Math.sin(angle),
  };
}

function beacon(ctx, x, y, r, state, alpha = 1) {
  const { rgb, color } = states[state];

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.globalCompositeOperation = 'lighter';
  halo(ctx, x, y, r * 4.75, rgb, 0.72);
  halo(ctx, x, y, r * 2, rgb, 0.89);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function orbitBand(ctx, f, factor, alpha) {
  const { cx, cy, rx, ry, angle, t } = f;
  const a = rx * factor;
  const b = ry * factor;

  ellipse(ctx, cx, cy, a, b, -angle, 'rgba(184,215,244,' + 0.25 * alpha + ')', 0.88);
  const rand = randomStream(487);

  for (let i = 0; i < 96; i++) {
    const theta = (TAU * i) / 96;
    const q = point(cx, cy, a, b, theta, angle);
    const length = i % 8 === 0 ? 5 : 1.6;
    const p = point(cx, cy, a + length, b + length, theta, angle);

    ctx.beginPath();
    ctx.moveTo(q.x, q.y);
    ctx.lineTo(p.x, p.y);
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = 'rgba(192,215,245,' + 0.39 * alpha + ')';
    ctx.stroke();
  }

  for (let i = 0; i < 13; i++) {
    const phase = TAU * rand() + (t * (0.016 + rand() * 0.042)) / factor;
    const pos = point(cx, cy, a, b, phase, angle);
    const size = 0.45 + rand() ** 2;

    ctx.beginPath();
    ctx.ellipse(cx, cy, a, b, -angle, phase - 0.018, phase);
    ctx.strokeStyle = 'rgba(196,220,253,' + 0.47 * alpha + ')';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    ctx.fillStyle = 'rgba(215,230,255,' + 0.8 * alpha + ')';
    ctx.fillRect(pos.x - size * 0.5, pos.y - size * 0.5, size, size);
  }
}

function meteorBelt(f, ctx) {
  const { cx, cy, rx, ry, angle, t } = f;
  const rand = randomStream(30271);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = '#bedaff';

  for (let i = 0; i < 1760; i++) {
    const spread = rand() + rand() + rand() - 1.5;
    const distance = 0.745 + spread * (i % 3 === 0 ? 0.1 : 0.033);
    const theta = rand() * TAU + t * (0.014 + rand() * 0.011);
    const p = point(cx, cy, rx * distance, ry * distance, theta, angle);
    const size = 0.32 + rand() ** 3 * 1.24;

    ctx.globalAlpha = (0.1 + 0.56 * rand()) * (1 - f.focus);
    ctx.fillRect(p.x, p.y, size, size);
  }

  ctx.restore();
}

function starDust(ctx, f) {
  const rand = randomStream(148);
  const { x, y, hole, t, w, h } = f;
  const r2 = hole * hole;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 118; i++) {
    const phase = rand() * TAU;
    const a = w * (rand() * 1.1 - 0.05) + Math.sin(t * 0.024 + phase) * 9;
    const b = h * (rand() * 1.1 - 0.05) + Math.cos(t * 0.037 + phase) * 6;
    const brightness = 0.5 + 0.48 * Math.sin(t * (0.61 + rand() * 0.37) + phase);

    if (f.focus < 0.3 && (a - x) ** 2 + (b - y) ** 2 < r2) {
      continue;
    }

    const r = 0.44 + 0.44 * brightness;

    ctx.fillStyle = 'rgba(195,223,247,' + brightness + ')';
    ctx.fillRect(a, b, r + 0.5, r + 0.5);

    if (i < 25) {
      halo(ctx, a, b, r * 13, '174,200,239', brightness * 0.45);
    }
  }

  ctx.restore();
}

// Near stars stretch as the camera flies toward or away from a planet. The same
// projection runs in reverse on the return trip, including mid-flight reversals.
function flightTrails(ctx, f, progress) {
  if (progress <= 0 || progress >= 1) {
    return;
  }

  const rand = randomStream(936);
  const velocity = Math.sin(Math.PI * progress);
  const width = Math.hypot(f.w, f.h) * 0.47;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 370; i++) {
    const theta = rand() * TAU;
    const depth = rand() * 0.94 + 0.06;
    const dist = width * (0.12 + depth * depth) * (0.46 + progress * 2.2);
    const tail = dist * (1 - velocity * (0.04 + 0.095 * rand()));
    const dx = Math.cos(theta);
    const dy = Math.sin(theta);
    const intensity = rand() ** 2 * velocity;

    ctx.beginPath();
    ctx.moveTo(f.cx + dx * tail, f.cy + dy * tail);
    ctx.lineTo(f.cx + dx * dist, f.cy + dy * dist);
    ctx.strokeStyle = 'rgba(182,214,255,' + intensity * 0.54 + ')';
    ctx.lineWidth = 0.55 + rand() * 0.89;
    ctx.stroke();
  }

  ctx.restore();
}

// A burst is decorative even for live data. Its paths are evaluated from elapsed time
// so a skipped animation frame never causes a comet to miss its planet.
function salvoBurst(ctx, f, targets, age) {
  if (age < 0 || age > 3.2) {
    return;
  }

  const { cx, cy, hole, w, h } = f;
  const rand = randomStream(729);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const ring = 1 - (1 - clamp(age / 1.6)) ** 2;
  const size = hole * 0.7 + Math.hypot(w, h) * 0.67 * ring;

  ctx.globalAlpha = (1 - ring) ** 1.9;
  ellipse(ctx, cx, cy, size, size, 0.0, '#ffdeb0', 1.4);
  ellipse(ctx, cx, cy, size * 1.018, size * 1.018, 0.0, '#ffb473', 0.6);
  ellipse(ctx, cx, cy, size, size, 0.0, 'rgba(255,168,86,.07)', 31);

  for (let i = 0; i < 190; i++) {
    const angle = TAU * rand();
    const u = clamp((age - rand() * 0.36) / (0.8 + rand() * 1.5));
    const radius = hole * 0.94 + (w + h) * 0.46 * rand() * (1 - (1 - u) ** 2);
    const len = Math.sin(u * Math.PI) * rand() * 18;

    ctx.globalAlpha = (1 - u) * rand();
    ctx.beginPath();
    ctx.moveTo(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
    ctx.lineTo(cx + (radius + len) * Math.cos(angle), cy + (radius + len) * Math.sin(angle));
    ctx.strokeStyle = '#ffcf91';
    ctx.lineWidth = 0.4 + rand();
    ctx.stroke();
  }

  for (let i = 0; i < targets.length; i++) {
    const dst = targets[i];
    const rgb = dst.color;
    const dx = dst.x - cx;
    const dy = dst.y - cy;
    const delay = (i % 8) * 0.092 + 0.06;
    const u = (age - delay) / 0.91;

    if (u < 0 || u > 2.45) {
      continue;
    }

    const bend = i % 3 === 0 ? -0.35 : 0.28;

    const arc = (q) => {
      const k = Math.sin(Math.PI * q) * bend;

      return [cx + dx * q - dy * k, cy + dy * q + dx * k];
    };

    const [a, b] = arc(clamp(u));

    for (let j = 0; j < 40; j++) {
      const q = u - j * 0.012;

      if (q < 0 || q > 1) {
        continue;
      }

      const [x, y] = arc(q);
      const [px, py] = arc(q - 0.013);

      ctx.globalAlpha = (1 - j / 40) ** 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(px, py);
      ctx.strokeStyle = 'rgb(' + rgb + ')';
      ctx.lineWidth = 3.35 - j * 0.078;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(' + rgb + ',.18)';
      ctx.lineWidth = 12 - j * 0.28;
      ctx.stroke();
      halo(ctx, x + rand() * 12 - 6, y + rand() * 12 - 6, rand() * 6, rgb, 0.81);
    }

    ctx.globalAlpha = 1;

    if (u <= 1) {
      halo(ctx, a, b, 48, rgb, 1);
      halo(ctx, a, b, 18, '255,248,215', 1);
      halo(ctx, a, b, 8, '255,255,255', 1);
    } else {
      const v = clamp((u - 1) / 1.4);
      const radius = (1 - (1 - v) ** 3) * Math.min(h, w) * 0.156;

      ctx.globalAlpha = (1 - v) ** 2;
      halo(ctx, a, b, 121, rgb, 1);
      ellipse(ctx, a, b, radius, radius, 0, 'rgba(' + rgb + ',.72)', 1.35);

      for (let j = 0; j < 80; j++) {
        const theta = rand() * TAU;
        const dist = radius * (0.14 + rand());
        const px = a + Math.cos(theta) * dist;
        const py = b + Math.sin(theta) * dist;

        halo(ctx, px, py, rand() * 5 + 2, rgb, 0.95);
      }
    }
  }

  ctx.restore();
}

function overlaps(r, box) {
  return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
}

function label(ctx, f, item, boxes, hot) {
  const { x, y, r, title, count, opacity } = item;
  const { view: w, h } = f;
  const compact = w < 740 || h < 510;
  const letter = compact ? 10 : 12;

  ctx.save();
  ctx.font = '600 ' + letter + 'px "Avenir Next", "Trebuchet MS", sans-serif';
  ctx.letterSpacing = compact ? '.5px' : '1.1px';
  let name = short(title.toUpperCase(), compact ? 12 : 23);
  const len = ctx.measureText(name).width;
  const width = len + (count ? 28 : 0);
  const dx = x > w * 0.5 ? 1 : -1;
  const dy = y > h * 0.5 ? 1 : -1;
  const sides = [
    [dx, dy],
    [dx, -dy],
    [-dx, dy],
    [-dx, -dy],
  ];
  let choice;
  const margin = compact ? 14 : 28;

  for (const [sx, sy] of sides) {
    const size = r * (compact ? 0.67 : 0.89) + (compact ? 9 : 18);
    const a = x + sx * size;
    const b = y + sy * size;
    const left = sx > 0 ? a + 6 : a - 6 - width;
    const top = b - (sy < 0 ? letter + 8 : -5);
    const area = {
      left: left - 4,
      right: left + width + 4,
      top: top - 6,
      bottom: top + letter + 6,
    };

    if (
      area.left < margin ||
      area.right > w - margin ||
      area.top < (compact ? 56 : 74) ||
      area.bottom > h - (compact ? 68 : 87)
    ) {
      continue;
    }

    const cost = boxes.filter((box) => overlaps(area, box)).length;

    if (!choice || cost < choice.cost) {
      choice = { a, b, left, top, area, cost, sx, sy };
    }

    if (cost === 0) {
      break;
    }
  }

  if (choice && (!choice.cost || hot)) {
    const { a, b, left, top, area, sx, sy } = choice;

    boxes.push(area);
    item.area = area;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    const attachment = (r + 5) * 0.707;

    ctx.moveTo(x + sx * attachment, y + sy * attachment);
    ctx.lineTo(a, b);
    ctx.lineTo(a + sx * (compact ? 8 : 16), b);
    ctx.lineWidth = 0.86;
    ctx.strokeStyle = hot ? '#ffdc9d' : 'rgba(223,237,255,.58)';
    ctx.stroke();
    ctx.fillStyle = hot ? '#ffdfa5' : '#dce6f5';
    ctx.fillRect(a - 1.25, b - 1.25, 2.5, 2.5);
    ctx.shadowBlur = 6;
    ctx.shadowColor = '#02060d';
    ctx.fillStyle = hot ? '#ffdfa5' : '#eff4fc';
    ctx.textBaseline = 'top';
    ctx.fillText(name, left, top);

    if (count) {
      ctx.font = '500 ' + (letter - 1) + 'px Menlo, monospace';
      ctx.letterSpacing = '0px';
      ctx.fillStyle = hot ? '#ffd492' : '#b2c1d5';
      ctx.fillText(String(count).padStart(2, '0'), left + len + 8, top + 1);
    }
  }

  ctx.restore();
}

class Galaxy {
  constructor(canvas, backdrop, callback) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.backdrop = backdrop;
    this.callback = callback;
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.paused = this.reduce;
    this.clock = 0;
    this.fired = -10;
    this.lastTime = 0;
    this.motion = 0;
    this.pitch = 0;
    this.inset = 0;
    this.panelOpen = false;
    this.zoom = 1;
    this.wantZoom = 1;
    this.groups = [];
    this.targets = [];
    this.hover = null;
    this.mark = null;
    this.marked = new Set();
    this.collapse = null;
    this.focus = 0;
    this.active = null;
    this.destination = null;
    this.pending = false;
    this.noise = clouds();
    this.worlds = new Worlds(this.noise);
    this.initSky();
    backdrop.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.sky = null;
      this.draw();
    });
    backdrop.addEventListener('webglcontextrestored', () => {
      this.initSky();
      this.draw();
    });
    this.bind();
    this.resize();
  }

  initSky() {
    try {
      this.sky = createSky(this.backdrop, this.noise);
    } catch (err) {
      console.warn('Using the canvas sky', err);
      this.sky = null;
    }
  }

  bind() {
    const el = this.canvas;
    const hit = (e) =>
      this.targets.find((it) => {
        const { area } = it;
        const x = e.clientX;
        const y = e.clientY;

        if (area && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) {
          return true;
        }

        return Math.hypot(x - it.x, y - it.y) <= it.hit;
      });
    let grab = null;

    el.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || this.collapse) {
        return;
      }

      grab = {
        x: e.clientX,
        y: e.clientY,
        theta: this.motion,
        pitch: this.pitch,
        moved: false,
        hit: hit(e),
      };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!e.isPrimary || this.collapse) {
        return;
      }

      if (grab) {
        const dx = e.clientX - grab.x;
        const dy = e.clientY - grab.y;

        if (Math.hypot(dx, dy) > 5) {
          grab.moved = true;
        }

        if (grab.moved) {
          this.callback('drag');
          this.motion = grab.theta + dx * 0.005;
          this.pitch = clamp(grab.pitch + dy * 0.0017, -0.16, 0.24);
          el.style.cursor = 'grabbing';
          this.draw();
        }

        return;
      }

      const found = hit(e);

      el.style.cursor = found ? 'pointer' : 'grab';
      this.setHover(found?.id || null);
    });
    el.addEventListener('pointerup', (e) => {
      if (!e.isPrimary || !grab) {
        return;
      }

      const item = grab.hit;

      if (!grab.moved) {
        this.callback(item?.kind || 'empty', item);
      }

      grab = null;
      el.style.cursor = 'grab';
    });
    el.addEventListener('pointercancel', () => {
      grab = null;
    });
    el.addEventListener('pointerleave', () => this.setHover(null));
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();

        if (this.collapse) {
          return;
        }

        this.callback('drag');
        this.magnify(-clamp(e.deltaY, -80, 80) * 0.003);
      },
      { passive: false }
    );
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.lastTime = 0;
      this.draw();
    });
  }

  resize() {
    this.w = innerWidth;
    this.h = innerHeight;
    this.scale = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = this.w * this.scale;
    this.canvas.height = this.h * this.scale;
    const dpr = Math.min(this.scale, Math.max(1, Math.sqrt(2500000 / (this.w * this.h))));

    this.backdrop.width = this.w * dpr;
    this.backdrop.height = this.h * dpr;
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.stars = starfield(this.w, this.h, this.scale);
    this.draw();
  }

  setHover(id) {
    if (this.hover === id) {
      return;
    }

    this.hover = id;
    this.callback(
      'hover',
      this.targets.find((p) => p.id === id)
    );
    this.draw();
  }

  magnify(by) {
    this.wantZoom = clamp(this.wantZoom + by, 0.68, 1.85);
    this.draw();
  }

  reset() {
    this.wantZoom = 1;
    this.pitch = 0;
    this.motion = 0;
    this.draw();
  }

  select(id) {
    this.destination = id;

    if (id) {
      this.active = id;
    }

    this.setHover(null);
    this.reset();
  }

  burst() {
    this.fired = this.clock;
    this.draw();
  }

  draw() {
    if (this.pending || document.hidden) {
      return;
    }

    this.pending = true;
    requestAnimationFrame((ms) => this.tick(ms));
  }

  tick(ms) {
    this.pending = false;
    const bursting = this.clock - this.fired < 3.3 || this.collapse;
    const dt = this.lastTime ? clamp((ms - this.lastTime) / 1000, 0, 0.066) : 0;

    this.lastTime = ms;

    if (!this.paused || bursting) {
      this.clock += dt;
    }

    const aim = this.destination ? 1 : 0;
    const instant = this.reduce || this.paused;

    this.focus = instant ? aim : clamp(this.focus + Math.sign(aim - this.focus) * dt * 1.22);

    if (!this.focus && !aim) {
      this.active = null;
    }

    const edge = this.panelOpen && this.w >= 900 ? 392 : 0;

    this.inset =
      instant || Math.abs(edge - this.inset) < 0.28
        ? edge
        : mix(this.inset, edge, 1 - Math.exp(-12 * dt));
    const delta = this.wantZoom - this.zoom;

    this.zoom =
      instant || Math.abs(delta) < 0.001
        ? this.wantZoom
        : this.zoom + delta * (1 - Math.exp(-15 * dt));
    this.render();

    if (
      !this.paused ||
      bursting ||
      this.zoom !== this.wantZoom ||
      this.focus !== aim ||
      this.inset !== edge
    ) {
      this.draw();
    } else {
      this.lastTime = 0;
    }
  }

  render() {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    const view = w - this.inset;
    const t = this.clock;
    const focus = smooth(this.focus);
    const compact = view < 740;
    const cx = view * 0.5;
    const cy = h * (compact ? 0.476 : 0.49);
    const tilt = compact ? 0.24 : 0.206;
    const entrance = this.reduce ? 0 : (1 - clamp(t / 1.48)) ** 3;
    const angle = tilt + Math.sin(t * 0.077) * 0.023 + this.pitch * 0.48 + entrance * 0.078;
    const rx = Math.min(view * (compact ? 0.384 : 0.412), h * 0.91) * this.zoom;
    const ry = Math.min(h * (compact ? 0.302 : 0.316), view * 0.62) * this.zoom * (1 + this.pitch);
    const baseHole = Math.min(h * 0.109, view * 0.088) * this.zoom;
    const age = t - this.fired;
    const flash =
      this.collapse?.flash(t) ?? (age < 0 ? 0 : Math.exp(-age * 3.6) * Math.min(age * 16, 1));
    const hole = baseHole * (1 + flash * 0.19 + focus * 0.65);
    const f = { w, h, cx, cy, rx, ry, angle, t, focus, hole, x: cx, y: cy, flash, view };
    const bodies = this.groups.map((g, i) => {
      const [factor, degrees] = place(i, this.groups.length);
      const theta =
        (degrees * Math.PI) / 180 +
        this.motion +
        0.14 * Math.sin((t * 0.059) / factor) -
        entrance * 0.125;
      const p = point(cx, cy, rx * factor, ry * factor, theta, angle);
      const z = 1 + Math.sin(theta) * 0.17;
      const scale = clamp(Math.min(view / 1340, h / 850), 0.46, 1.48);
      const size = Math.min(47, 13 + Math.sqrt(g.rows.length) * 8.7);
      const r = size * z * scale * this.zoom;

      if (g.id === this.active) {
        f.x = cx - (p.x - cx) * focus;
        f.y = cy - (p.y - cy) * focus;
      }

      return { p, r, i, g, theta };
    });

    ctx.clearRect(0, 0, w, h);

    if (this.sky) {
      this.sky(f);
    } else {
      drawHaloSky(ctx, f);
    }

    ctx.save();

    if (focus < 0.79) {
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.moveTo(f.x + hole, f.y);
      ctx.arc(f.x, f.y, hole, 0, TAU);
      ctx.clip('evenodd');
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(this.stars, 0, 0, w, h);
    starDust(ctx, f);

    if (!this.reduce) {
      const arrival = this.clock < 1.48 ? smooth(this.clock / 1.48) : 0;

      flightTrails(ctx, f, focus || arrival);
    }

    ctx.restore();
    this.targets = [];
    const glow = [];
    const opacity = 1 - smooth(clamp(focus * 1.65));

    if (opacity > 0) {
      if (!focus) {
        this.targets.push({ x: cx, y: cy, hit: hole, id: 'core', kind: 'burst' });
      }

      const spread = 1 + focus * 1.5;
      const system = { ...f, rx: rx * spread, ry: ry * spread };

      ctx.save();
      ctx.globalAlpha = opacity;

      for (const factor of [0.64, 0.86, 1]) {
        orbitBand(ctx, system, factor, 1);
      }

      meteorBelt(system, ctx);
      ctx.restore();
    }

    const tags = [];
    const boxes = [];

    for (const { p, r, i, g, theta } of bodies) {
      const diving = g.id === this.active;

      if (!diving && opacity <= 0) {
        continue;
      }

      const expand = diving ? 1 - focus : 1 + focus * 1.5;
      const x = cx + (p.x - cx) * expand;
      const y = cy + (p.y - cy) * expand;
      const radius = diving ? mix(r, baseHole * 1.32, focus) : r;
      const color = planets[i % planets.length].light;
      const hot =
        this.hover === g.id || g.rows.some((s) => s.id === this.mark || s.id === this.hover);
      const lit = hot ? 1 : 0;

      ctx.save();
      ctx.globalAlpha = diving ? 1 : opacity;
      // atan2 wraps on the left. Interpolate the shortest arc for a smooth approach.
      const direction = Math.atan2(cy - p.y, cx - p.x) + 0.4;
      const rot =
        -0.17 + Math.atan2(Math.sin(direction), Math.cos(direction)) * (diving ? 1 - focus : 1);

      this.worlds.draw(ctx, i, x, y, radius, rot, lit);

      if (hot && !diving) {
        ellipse(ctx, x, y, radius + 5, radius + 5, 0, 'rgba(' + color + ',.8)', 1.2);
      }

      boxes.push({
        left: x - radius - 4,
        right: x + radius + 4,
        top: y - radius - 4,
        bottom: y + radius + 4,
      });

      if (!focus) {
        const target = {
          x,
          y,
          r: radius,
          hit: Math.max(21, radius + 6),
          id: g.id,
          kind: 'space',
          title: g.name,
          count: g.rows.length,
          opacity: 1,
          color,
        };

        tags.push(target);
        this.targets.push(target);
        glow.push(target);
      } else if (diving && focus === 1) {
        this.targets.push({ x, y, hit: radius, id: g.id, kind: 'home' });
      }

      this.satellites(ctx, f, g, x, y, radius, diving ? focus : 0, theta, glow, tags, hot);
      ctx.restore();
    }

    // Draw labels after the bodies. Prefer the selected session over a lower-priority label.
    tags.sort(
      (a, b) =>
        Number(b.id === this.mark || b.id === this.hover) -
        Number(a.id === this.mark || a.id === this.hover)
    );

    for (const item of tags) {
      label(ctx, f, item, boxes, item.id === this.mark || item.id === this.hover);
    }

    this.targets.sort((a, b) => a.hit - b.hit);

    if (!this.collapse) {
      salvoBurst(ctx, f, glow, age);
    } else if (this.reduce || this.collapse.draw(ctx, f, this.targets, this.callback)) {
      this.collapse = null;
      this.callback('cleared');
    }
  }

  satellites(ctx, f, g, x, y, r, focus, theta, glow, tags, hot) {
    const { rx, ry, angle, t } = f;
    const count = g.rows.length;
    const layers = count > 14 ? 3 : count > 4 ? 2 : 1;
    const base = ((g.index % 3) - 1) * 0.38 - 0.12;

    for (let layer = 0; layer < layers; layer++) {
      const factor = layers === 1 ? 0.81 : 0.6 + (0.37 * layer) / (layers - 1);
      const a = mix(r * (1.55 + layer * 0.51) + 5, rx * factor, focus);
      const b = mix(r * (0.9 + layer * 0.37) + 6, ry * factor, focus);
      const tilt = mix(base, angle, focus);
      const intensity = (hot ? 0.43 : 0.24) + focus * 0.15;

      ellipse(ctx, x, y, a, b, -tilt, 'rgba(179,214,238,' + intensity + ')', 0.85);
      const current = g.rows.filter((_, i) => i % layers === layer);

      for (let j = 0; j < current.length; j++) {
        const row = current[j];
        const { rgb, color } = states[row.status];
        const step = TAU / current.length;
        const phase = theta * 0.95 + g.index * 1.74 + layer * 1.1 + (t * 0.088) / (layer + 1);
        const spin = phase + step * j;
        const pos = point(x, y, a, b, spin, tilt);
        const selected = row.id === this.mark || row.id === this.hover;
        const marked = this.marked.has(row.id);
        const gone = this.collapse?.ids.has(row.id) && t >= this.collapse.start;
        const working = row.status === 'working';
        const waiting = row.status === 'blocked' || row.status === 'error';
        const pulse = working || waiting ? 0.76 + 0.24 * Math.sin(t * 3 + phase + j) : 0.79;
        const radius = mix(
          count > 14 ? 1.65 : working || waiting ? 2.65 : 2.1,
          working ? 6 : 5,
          focus
        );

        if (!gone && (working || selected)) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';

          for (let n = 0; n < 12; n++) {
            const span = Math.min(0.72, step * 0.66) * 0.083;

            ctx.beginPath();
            ctx.ellipse(x, y, a, b, -tilt, spin - (n + 1) * span, spin - n * span);
            ctx.lineWidth = (1 - n / 15) * (selected ? 3.7 : 2.15);
            ctx.strokeStyle = 'rgba(' + rgb + ',' + 0.74 * (1 - n / 12) ** 2 + ')';
            ctx.stroke();
          }

          ctx.restore();
        }

        if (!gone) {
          beacon(ctx, pos.x, pos.y, radius * (selected ? 1.54 : 1), row.status, pulse);
        }

        if (marked && !gone) {
          halo(ctx, pos.x, pos.y, 22, '255,142,61', 0.72);
          ellipse(ctx, pos.x, pos.y, 10, 10, 0, '#ffb077', 1.6);
        }

        if (!gone && (waiting || selected)) {
          const pad = selected ? 7 : 2 + ((t * 5) % 6);

          ellipse(ctx, pos.x, pos.y, radius + pad, radius + pad, 0, color, selected ? 1.4 : 0.74);
        }

        const target = {
          ...pos,
          r: radius + 2,
          id: row.id,
          kind: 'session',
          title: row.title,
          hit: focus === 1 ? 18 : 8,
          opacity: focus,
          color: rgb,
          space: g.id,
        };

        if (focus === 1) {
          tags.push(target);
          glow.push(target);
        }

        if (f.focus === 0 || focus === 1) {
          this.targets.push(target);
        }
      }
    }
  }
}
