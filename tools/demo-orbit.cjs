// Capture the real offline artwork at a fixed timestep. No native bridge or live session names.
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { webkit } = require('playwright-core');

const output = resolve(__dirname, '../tmp/orbit-demo');
const fps = 30;
const duration = 19;

async function capture(frames) {
  const browser = await webkit.launch();

  try {
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 1600, height: 1000 },
      reducedMotion: 'no-preference',
    });
    const errors = [];

    page.on('pageerror', (err) => errors.push(err));
    await page.addInitScript(() => {
      const pending = [];

      window.requestAnimationFrame = (callback) => pending.push(callback);
      window.step = (ms) => pending.splice(0).forEach((callback) => callback(ms));
    });
    await page.goto(pathToFileURL(resolve(__dirname, '../orbit/index.html')).href);
    await page.evaluate((seconds) => {
      if (native || source !== 'demo' || !scene.sky) {
        throw Error('Capture needs the offline WebGL showcase.');
      }

      // Render the same notes on an offline clock. Recording never uses the system audio device.
      const ctx = new OfflineAudioContext(1, seconds * 48000, 48000);

      sound.context = ctx;
      sound.gain = ctx.createGain();
      sound.gain.connect(ctx.destination);
      sound.gain.gain.value = 0.62;
      sound.gain.gain.setValueAtTime(0.62, seconds - 1.2);
      sound.gain.gain.linearRampToValueAtTime(0, seconds);
      sound.on = true;
      $('sound').setAttribute('aria-pressed', 'true');
      const note = sound.note.bind(sound);

      sound.note = (hz, delay, ...args) => note(hz, scene.clock + delay, ...args);
      sound.sustain();
      sound.arrive(3);
    }, duration);

    for (let frame = 0; frame < fps * duration; frame++) {
      await page.evaluate(
        ({ frame, fps }) => {
          if (frame === 36 || frame === 180) {
            fire();
          }

          if (frame === 126) {
            travel('space:Relay');
          }

          if (frame === 264) {
            travel(null);
          }

          if (frame === 300 || frame === 462) {
            tidy();
          }

          if (frame === 186 || frame === 372) {
            sound.sustain();
          }

          window.step(1000 + (frame * 1000) / fps);
        },
        { frame, fps }
      );

      if (errors.length) {
        throw errors[0];
      }

      const name = String(frame).padStart(4, '0') + '.png';

      await page.screenshot({ path: join(frames, name) });

      if (frame % 90 === 0) {
        console.log('Frames', frame, '/', fps * duration);
      }
    }

    const samples = await page.evaluate(async () => {
      const result = await sound.context.startRendering();
      const bytes = new Uint8Array(result.getChannelData(0).buffer);
      let text = '';

      for (let i = 0; i < bytes.length; i += 8192) {
        text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }

      return btoa(text);
    });

    writeFileSync(join(frames, 'score.f32'), Buffer.from(samples, 'base64'));
  } finally {
    await browser.close();
  }

  execFileSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-v',
      'error',
      '-y',
      '-framerate',
      String(fps),
      '-i',
      '%04d.png',
      '-f',
      'f32le',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-i',
      'score.f32',
      '-c:v',
      'libx264',
      '-crf',
      '16',
      '-preset',
      'fast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '144k',
      '-movflags',
      '+faststart',
      join(output, 'Salvo.mp4'),
    ],
    { cwd: frames, stdio: 'inherit' }
  );

  // The README loop starts just before Tidy, then brings the six lights back.
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-framerate',
      String(fps),
      '-start_number',
      '289',
      '-i',
      '%04d.png',
      '-vf',
      'fps=15,scale=1008:630:flags=lanczos',
      '-frames:v',
      '136',
      'mini-%04d.png',
    ],
    { cwd: frames, stdio: 'inherit' }
  );
  const stills = readdirSync(frames)
    .filter((file) => file.startsWith('mini-'))
    .sort();

  execFileSync(
    'img2webp',
    [
      '-loop',
      '0',
      '-d',
      '67',
      '-lossy',
      '-q',
      '77',
      '-m',
      '4',
      ...stills,
      '-o',
      join(output, 'salvo-orbit.webp'),
    ],
    { cwd: frames, stdio: 'inherit' }
  );
  console.log('Preview and movie saved in', output);
}

async function main() {
  mkdirSync(output, { recursive: true });
  const frames = mkdtempSync(join(output, 'frames-'));

  try {
    await capture(frames);
  } finally {
    rmSync(frames, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
