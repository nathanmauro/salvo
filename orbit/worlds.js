// All art is generated locally. Keep a lit surface per planet so the map can animate
// at display speed without re-sampling the terrain or allocating a scene graph.
const planets = [
  { light: [109, 229, 241], land: [38, 111, 156], dark: [8, 24, 53], kind: 'ocean' },
  { light: [255, 201, 141], land: [190, 109, 57], dark: [55, 22, 17], kind: 'giant' },
  { light: [185, 184, 255], land: [103, 92, 188], dark: [26, 15, 55], kind: 'storm' },
  { light: [162, 226, 190], land: [54, 137, 109], dark: [14, 34, 46], kind: 'ocean' },
  { light: [255, 140, 99], land: [174, 53, 28], dark: [49, 16, 18], kind: 'rock' },
  { light: [107, 174, 255], land: [60, 91, 216], dark: [13, 26, 73], kind: 'giant' },
  { light: [250, 216, 168], land: [200, 151, 122], dark: [68, 31, 20], kind: 'rock' },
  { light: [255, 163, 211], land: [185, 74, 140], dark: [58, 15, 48], kind: 'storm' },
];

function canvasOf(w, h = w) {
  const canvas = document.createElement('canvas');

  canvas.width = w;
  canvas.height = h;

  return canvas;
}

function halo(ctx, x, y, r, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);

  g.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
  g.addColorStop(0.21, 'rgba(' + color + ',' + alpha * 0.48 + ')');
  g.addColorStop(0.52, 'rgba(' + color + ',' + alpha * 0.135 + ')');
  g.addColorStop(1, 'rgba(' + color + ',0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function starfield(w, h, scale) {
  const c = canvasOf(w * scale, h * scale);
  const ctx = c.getContext('2d');

  ctx.scale(scale, scale);
  const rand = randomStream(307);

  for (let i = 0; i < (w * h) / 234; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const luminosity = rand() ** 6;
    const color = rand() > 0.81 ? '255,204,161' : rand() > 0.6 ? '173,208,255' : '221,236,255';
    const size = 0.44 + rand() * 0.7 + luminosity * 0.77;
    const alpha = 0.14 + rand() * 0.31 + luminosity * 0.54;

    if (luminosity > 0.72) {
      halo(ctx, x, y, 4 + luminosity * 4, color, alpha * 0.27);
    }

    if (luminosity > 0.97 && rand() > 0.28) {
      halo(ctx, x, y, 16, color, 0.34);
      ctx.fillStyle = 'rgba(' + color + ',.21)';
      ctx.fillRect(x - 0.4, y - 5, 0.8, 10);
      ctx.fillRect(x - 6, y - 0.4, 12, 0.8);
    }

    ctx.fillStyle = 'rgba(' + color + ',' + alpha + ')';
    ctx.beginPath();
    ctx.arc(x, y, size * 0.54, 0, TAU);
    ctx.fill();
  }

  return c;
}

function surface(palette, seed, noise, size) {
  const { light, land, dark, kind } = palette;
  const c = canvasOf(size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const rand = randomStream(seed + 100);
  const shift = rand() * 513;

  function tex(x, y, layer = 0) {
    const a = Math.floor(x + shift) & 511;
    const b = Math.floor(y - shift) & 511;

    return noise[4 * (a + 512 * b) + layer] / 255;
  }

  const giant = kind === 'giant';
  const ocean = kind === 'ocean';
  const rock = kind === 'rock';

  for (let iy = 0; iy < size; iy++) {
    for (let ix = 0; ix < size; ix++) {
      const x = ((ix + 0.5) * 2) / size - 1;
      const y = ((iy + 0.5) * 2) / size - 1;
      const d = x * x + y * y;

      if (d >= 1) {
        continue;
      }

      const z = Math.sqrt(1 - d);
      const u = Math.atan2(x, z) * 190;
      const v = Math.asin(y) * 220;
      const shear = tex(u * 0.69, v * 0.75) * 53 + tex(u * 2.2, v * 2.4) * 12;
      const warp = tex(u + shear, v + shear, 1);
      const rough = tex(u * 3.2, v * 3.2);
      const up = giant ? u * 0.18 + warp * 4 : u + shear * 0.75;
      const storm = giant ? 59 * Math.exp(-((u - 70) ** 2 / 2500 + (v - 60) ** 2 / 400)) : 0;
      const vp = giant ? v * 1.96 + shear * 0.7 + storm + warp * 7 : v + warp * 19;
      const height = tex(up, vp) + 0.44 * tex(up * 2.4, vp * 2.4) + 0.27 * rough;
      const ridges = tex(up * 1.2, vp * 1.8, 1);
      const plains = clamp((height - 0.55) * 1.77);
      const foam = clamp((ridges + 0.5 * rough - 0.54) * 1.37);
      const detail = tex(ix, iy, 2) - 0.5;
      let tone = plains * 0.71 + foam * 0.48;
      let frost = clamp((height - 0.94) * 2.86);

      if (giant) {
        const bands =
          Math.cos(vp * 0.056) + 0.36 * Math.sin(vp * 0.34) + 0.12 * Math.sin(vp * 0.82);

        tone = clamp(0.47 + bands * 0.169 + foam * 0.39 + plains * 0.12);
        frost = clamp((tone - 0.61) * 1.55);
      } else if (ocean) {
        const cloud = tex(u - shear * 1.6, v + shear * 2.4, 1);
        const coast = clamp((height - 0.84) * 18);

        tone = coast * (0.46 + plains * 0.44) + foam * 0.28;
        frost = clamp((cloud + 0.48 * rough - 0.795) * 2.7 + Math.pow(Math.abs(y), 12));
      } else if (rock) {
        tone = clamp(tone * 0.85 + tex(u * 7, v * 7, 1) * 0.4);
        frost *= 0.25;
      }

      const incidence = 0.845 * x - 0.32 * y + 0.305 * z;
      const sun = Math.pow(clamp(incidence + (rock ? (rough - 0.5) * 0.33 : 0)), 0.68);
      const edge = (1 - z) ** 3.5;
      const shine = (1 - z) ** 1.8 * clamp(incidence + 0.27);
      const city = ocean && height > 0.85 && height < 0.92 && detail > 0.429 && incidence < 0;
      const intensity = city ? rand() : 0;
      const i = (iy * size + ix) * 4;

      for (let j = 0; j < 3; j++) {
        const color = mix(dark[j], land[j], clamp(tone * 1.73));
        const albedo = mix(color, light[j], clamp(tone * 1.82 - 1.05));
        const terrain = mix(albedo, 247, frost * 0.83);
        const night = dark[j] * 0.27 + light[j] * 0.05 + 3;
        const glow = edge * light[j] * 0.83 + (light[j] + 44) * shine;
        const lit = (terrain * (0.99 + 0.1 * detail) + 9) * sun;
        const cities = intensity * [248, 151, 64][j];

        img.data[i + j] = night + glow + lit + cities + detail * (rock ? 30 : 12);
      }

      img.data[i + 3] = clamp((1 - d) * size * 0.28) * 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  return c;
}

function rings(ctx, radius, front, light, tilt) {
  ctx.save();
  ctx.rotate(tilt);
  ctx.scale(1, 0.245);
  const rand = randomStream(118);

  for (let i = 0; i < 80; i++) {
    const r = (1.27 + i * 0.0075) * radius;
    const a = i > 54 && i < 61 ? 0.04 : 0.12 + rand() * 0.46;

    ctx.beginPath();
    ctx.ellipse(0, 0, r, r, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
    ctx.strokeStyle = 'rgba(' + light + ',' + a + ')';
    ctx.lineWidth = Math.max(0.54, radius * 0.008);
    ctx.stroke();
  }

  ctx.restore();
}

class Worlds {
  constructor(noise) {
    this.noise = noise;
    this.cache = new Map();
  }

  draw(ctx, index, x, y, r, rotation, glow) {
    const palette = planets[index % planets.length];
    const { light, kind } = palette;
    const large = r > 58;
    const key = index + ':' + large;

    if (!this.cache.has(key)) {
      if (this.cache.size > 36) {
        this.cache.delete(this.cache.keys().next().value);
      }

      this.cache.set(key, surface(palette, index, this.noise, large ? 664 : 152));
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.globalCompositeOperation = 'lighter';
    halo(ctx, 0, 0, r * 2.85, light, 0.36 + glow * 0.32);
    halo(ctx, 0, 0, r * 1.21, light, 0.82);
    ctx.globalCompositeOperation = 'source-over';
    const tilted = rotation;

    if (kind === 'giant') {
      rings(ctx, r, false, light, tilted);
    }

    ctx.save();
    ctx.rotate(rotation);
    ctx.drawImage(this.cache.get(key), -r, -r, r * 2, r * 2);
    ctx.restore();

    if (kind === 'giant') {
      rings(ctx, r, true, light, tilted);
    }

    ctx.restore();
  }
}

// When WebGL is unavailable, the orbits, planets and interactions still work on a 2D canvas.
function drawHaloSky(ctx, frame) {
  const { x, y, angle, hole, focus, flash } = frame;

  ctx.save();
  ctx.globalAlpha = 1 - focus;
  ctx.translate(x, y);
  ctx.rotate(-angle);
  ctx.scale(hole, hole);
  const rand = randomStream(38);

  halo(ctx, 0, 0, 5, '255,103,40', 0.8);
  ctx.lineWidth = 0.012;

  for (let i = 0; i < 260; i++) {
    const r = 1 + rand() ** 1.6 * 0.84;

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.strokeStyle = 'rgba(255,165,93,' + (0.05 + rand() * 0.25) + ')';
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, TAU);
  ctx.fillStyle = '#030203';
  ctx.fill();
  ctx.strokeStyle = '#fff9d8';
  ctx.lineWidth = 0.024;
  ctx.stroke();
  ctx.globalCompositeOperation = 'lighter';

  for (let i = 0; i < 420; i++) {
    const r = 1.45 + rand() ** 2 * 6;

    ctx.beginPath();
    ctx.ellipse(0, 0.14, r, r * 0.12, 0, 0, Math.PI);
    ctx.strokeStyle = 'rgba(255,174,111,' + 0.4 / r + ')';
    ctx.stroke();
  }

  ctx.scale(1, 0.066);
  halo(ctx, 0, 3, 7, '255,175,99', 1);
  halo(ctx, 0, 3, 4, '255,240,208', 0.85 + flash * 0.15);
  ctx.restore();
}
