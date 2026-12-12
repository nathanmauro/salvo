// The simulation never calls the native bridge. In a live run it receives only the
// identities with a confirmed "closed" outcome, never the larger list a plan proposed.
function inward(ctx, f, item, progress, seed) {
  const { cx, cy, hole } = f;
  const x = item.x - cx;
  const y = item.y - cy;
  const start = Math.atan2(y, x);
  const distance = Math.hypot(x, y);
  const rand = randomStream(981 + seed);
  const tint = seed % 2 ? '255,115,69' : '255,183,90';

  if (progress < 0) {
    const q = 1 - clamp(-progress * 1.4);
    const r = 10 + q * 3 + Math.sin(f.t * 9) * 2;

    halo(ctx, item.x, item.y, 30 + q * 25, tint, 0.68);

    for (let i = 0; i < 3; i++) {
      const a = f.t * 2 + (i * TAU) / 3;

      ctx.beginPath();
      ctx.arc(item.x, item.y, r, a, a + 1.62);
      ctx.strokeStyle = 'rgb(' + tint + ')';
      ctx.lineWidth = 1.58;
      ctx.stroke();
    }

    return;
  }

  // Infall accelerates and curls more sharply as each fragment reaches the photon ring.
  const path = (s, spread = 0) => {
    const q = clamp(s);
    const r = mix(distance, hole * 0.978, Math.sin(q * q * Math.PI * 0.5));
    const a = start - 0.19 * q - 2.91 * q * q * q;

    return [cx + Math.cos(a) * (r + spread), cy + Math.sin(a) * (r + spread)];
  };

  const fade = 1 - smooth(clamp((progress - 1) * 2.12));

  ctx.globalAlpha = fade;

  for (let j = 0; j < 65; j++) {
    const s = progress - j * 0.0055;

    if (s <= 0 || s > 1) {
      continue;
    }

    const [a, b] = path(s);
    const [u, v] = path(s - 0.006);
    const energy = (1 - j / 65) ** 2;

    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(u, v);

    for (const [size, color] of [
      [19, 'rgba(' + tint + ',.115)'],
      [5, 'rgb(' + tint + ')'],
      [2, '#fff1c9'],
    ]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 0.16 + energy * size;
      ctx.stroke();
    }
  }

  for (let j = 0; j < 96; j++) {
    const lag = rand() * 0.38;
    const s = progress - lag;

    if (s <= 0 || s >= 1) {
      continue;
    }

    const scatter = (rand() - 0.5) * (40 + lag * 130) * Math.sin(Math.PI * s);
    const [a, b] = path(s, scatter);
    const [u, v] = path(s - 0.004, scatter);

    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(u, v);
    ctx.lineWidth = 0.48 + rand() * 1.48;
    ctx.strokeStyle = 'rgba(' + tint + ',' + (0.24 + rand() * 0.71) + ')';
    ctx.stroke();
    halo(ctx, a, b, rand() * 7 + 3, tint, 0.35);
  }

  const [a, b] = path(progress);

  halo(ctx, a, b, 76, tint, 0.81);
  halo(ctx, a, b, 25, '255,226,150', 1);
  halo(ctx, a, b, 11, '255,255,255', 1);

  if (progress >= 1) {
    const q = clamp((progress - 1) * 2.11);

    for (let j = 0; j < 52; j++) {
      const angle = rand() * TAU;
      const len = q * rand() * Math.min(121, hole);

      halo(ctx, a + Math.cos(angle) * len, b + Math.sin(angle) * len, rand() * 6 + 3, tint, 0.85);
    }

    ellipse(
      ctx,
      cx,
      cy,
      hole * (1 + q * 0.28),
      hole * (1 + q * 0.28),
      0,
      'rgba(255,194,128,.46)',
      1.4
    );
  }

  ctx.globalAlpha = 1;
}

class Collapse {
  constructor(ids, time) {
    this.ids = new Set(ids);
    this.start = time;
    this.step = Math.min(0.26, 1.36 / Math.max(1, ids.length - 1));
    this.count = -1;
  }

  phase(t, index) {
    return (t - this.start - 1.16 - this.step * index) / 1.52;
  }

  flash(t) {
    const q = this.phase(t, 0);
    const end = this.phase(t, this.ids.size - 1);

    return 0.71 * smooth(clamp((q - 0.76) * 4)) * (1 - smooth(clamp((end - 1) * 1.88)));
  }

  draw(ctx, f, targets, callback) {
    const elapsed = f.t - this.start;
    const picked = targets.filter((item) => this.ids.has(item.id));

    if (elapsed < 0) {
      return false;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const wave = clamp(elapsed / 1.32);
    const size = f.hole + Math.hypot(f.w, f.h) * 0.58 * wave;

    ctx.globalAlpha = (1 - wave) * 0.75;
    ellipse(ctx, f.cx, f.cy, size, size, 0, '#ffcb90', 1);
    ellipse(ctx, f.cx, f.cy, size, size, 0, 'rgba(255,150,64,.07)', 48);
    ctx.globalAlpha = 1;
    let count = 0;

    for (const [i, item] of picked.entries()) {
      const phase = this.phase(f.t, i);

      if (phase >= 1) {
        count++;
      }

      if (phase < 1.49) {
        inward(ctx, f, item, phase, i);
      }
    }

    ctx.restore();

    if (count !== this.count) {
      this.count = count;
      callback('progress', { count, total: this.ids.size });
    }

    return this.phase(f.t, this.ids.size - 1) > 1.56;
  }
}

const demoTidyIds = ['demo-4', 'demo-9', 'demo-13', 'demo-19', 'demo-23', 'demo-24'];
let review = null;
let tidying = false;
let demoCleared = false;
let cleanup = null;

function tidyTitle() {
  $('tidy').hidden = source === 'tmux';
  $('tidy').disabled = tidying || Boolean(cleanup);
  $('tidy').querySelector('span').textContent = demoCleared ? 'Restore' : 'Tidy';
  $('tidy').setAttribute('aria-label', demoCleared ? 'Restore' : 'Tidy');
  $('tidy').title = demoCleared ? 'Restore showcase sessions (D)' : 'Preview cleanup (D)';
}

function startCollapse(ids, mode, failures = []) {
  closePanel(mode === 'preview');
  scene.marked = new Set();
  const delay = scene.focus > 0.01 ? 0.9 : 0;

  $('tooltip').hidden = true;
  travel(null);
  scene.mark = null;
  scene.hover = null;
  cleanup = { ids, mode, failures };
  scene.collapse = new Collapse(ids, scene.clock + delay);

  if (!scene.reduce) {
    sound.collapse(ids.length, scene.collapse.step, delay);
  }

  tidyTitle();
  scene.draw();
}

function progress({ count, total }) {
  const label = { demo: 'Showcase', preview: 'Preview', closed: 'Herdr' }[cleanup.mode];
  const chip = $('sequence');

  chip.hidden = false;
  chip.replaceChildren(
    element('span', '', label + ' · Tidy'),
    element('b', '', count + ' / ' + total)
  );
}

function finishCollapse() {
  const { ids, mode, failures } = cleanup;

  cleanup = null;
  $('sequence').hidden = true;

  if (mode === 'preview') {
    showReview('Preview complete. No sessions were closed.');
  } else {
    updateRows(rows.filter((row) => !ids.includes(row.id)));

    if (mode === 'demo') {
      demoCleared = true;

      if (toured && resumeTour) {
        resumeTour();
        resumeTour = null;
      } else {
        notify(count(ids.length, 'showcase session') + ' cleared. Restore brings them back.');
      }
    } else {
      const message = count(ids.length, 'session') + ' closed in Herdr.';

      notify([message, ...failures].join(' '));
      refresh(true);
    }
  }

  tidyTitle();
}

function dismissReview() {
  if (!review) {
    return;
  }

  review = null;
  $('review').hidden = true;
  $('review').replaceChildren();
  scene.marked.clear();
  scene.draw();

  if (source !== 'demo') {
    clearTimeout(poll);
    poll = setTimeout(() => refresh(), 12000);
  }
}

function showReview(message = '') {
  $('index').setAttribute('aria-expanded', 'true');
  showPanel();
  $('panel-name').textContent = 'Tidy · ' + sources[source][0];
  $('catalog').hidden = true;
  $('previous').hidden = true;
  $('inspect').hidden = true;
  $('refresh').hidden = true;
  const box = $('review');

  box.hidden = false;
  box.replaceChildren();
  const plan = review;
  const status = element('p', 'review-status');

  status.textContent = message || count(plan.close.length, 'session') + ' eligible for closing';
  box.append(status);
  const list = element('div', 'candidates');
  const chosen = new Set(plan.chosen);
  const buttons = element('div', 'review-actions');
  const preview = button('outlined', 'Play preview', () => {
    if (!chosen.size) {
      return;
    }

    plan.chosen = Array.from(chosen);
    startCollapse(plan.chosen, 'preview');
  });

  preview.prepend(icon('play'));
  const apply = button('outlined commit', '', () => submitTidy(Array.from(chosen)));

  function reflect() {
    scene.marked = chosen;
    scene.draw();
    preview.disabled = !chosen.size;
    apply.disabled = !chosen.size;
    apply.textContent = 'Close ' + chosen.size + '…';
  }

  for (const id of plan.close) {
    const row = rows.find((r) => r.id === id);
    const option = element('label', 'candidate');
    const checkbox = element('input');

    checkbox.type = 'checkbox';
    checkbox.checked = chosen.has(id);

    checkbox.onchange = () => {
      if (checkbox.checked) {
        chosen.add(id);
      } else {
        chosen.delete(id);
      }

      reflect();
    };

    const desc = element('span', '', row.title);

    desc.append(element('small', '', row.space + ' · ' + row.address + ' · ' + row.status));
    option.append(checkbox, desc);
    list.append(option);
  }

  if (plan.skipped.length) {
    const protectedList = element('details');

    protectedList.append(element('summary', '', plan.skipped.length + ' protected by herd'));

    for (const item of plan.skipped) {
      const p = element('p', '', item.name);

      p.append(element('small', '', item.why));
      protectedList.append(p);
    }

    list.append(protectedList);
  }

  for (const reason of plan.issues) {
    list.append(element('p', 'reason', reason));
  }

  if (!plan.close.length && !plan.issues.length) {
    list.append(element('p', 'reason', 'No older sessions need closing.'));
  }

  if (plan.close.length) {
    buttons.append(preview);

    if (!plan.issues.length && source === 'herdr') {
      buttons.append(apply);
    }
  } else {
    buttons.append(button('outlined', 'Back to map', closePanel));
  }

  box.append(list, buttons);
  reflect();
}

async function submitTidy(ids) {
  if (tidying || source !== 'herdr' || !ids.length) {
    return;
  }

  tidying = true;
  tidyTitle();
  $('review').inert = true;
  $('dismiss').disabled = true;
  const plan = review;
  const line = $('review').querySelector('.review-status');
  const saved = line.textContent;

  line.textContent = 'Waiting for confirmation and herd rechecks…';

  try {
    const result = await native.postMessage({ action: 'apply', source, ids });

    if (result.cancelled) {
      line.textContent = saved;

      return;
    }

    if (result.error) {
      throw new Error(result.error);
    }

    const confirmed = result.closed.filter((id) => ids.includes(id));

    if (confirmed.length) {
      startCollapse(confirmed, 'closed', result.failures);
    } else {
      closePanel();
      notify(result.failures.join(' ') || 'herd did not confirm any closures.', true);
    }
  } catch (error) {
    if (plan === review) {
      closePanel();
    }

    notify(error.message, true);
  } finally {
    tidying = false;
    $('review').inert = false;
    $('dismiss').disabled = false;
    tidyTitle();
  }
}

function restoreDemo() {
  demoCleared = false;
  updateRows(showcase());
  tidyTitle();
  notify('');
  fire();
}

async function tidy() {
  if (tidying || cleanup || source === 'tmux') {
    return;
  }

  home();

  if (source === 'demo') {
    if (demoCleared) {
      restoreDemo();
    } else {
      const ids = demoTidyIds.filter((id) => rows.some((row) => row.id === id));

      startCollapse(ids, 'demo');
    }

    return;
  }

  clearTimeout(poll);
  const turn = ++generation;

  tidying = true;
  tidyTitle();
  notify('Checking the herd tidy plan…', true);
  const cancel = button('', 'Cancel', () => {
    generation++;
    tidying = false;
    tidyTitle();
    notify('');
    refresh();
  });

  cancel.id = 'cancel-plan';
  $('notice').append(cancel);

  try {
    const snapshot = await bridge('plan');

    if (turn !== generation) {
      return;
    }

    notify('');
    updateRows(snapshot.sessions);
    $('refresh').disabled = false;
    document.querySelector('.signal').style.setProperty('--state', states.working.color);
    review = { ...snapshot, chosen: [...snapshot.close] };
    showReview();
  } catch (error) {
    if (turn !== generation) {
      return;
    }

    notify(error.message, true);
    poll = setTimeout(() => refresh(), 12000);
  } finally {
    if (turn === generation) {
      tidying = false;
      tidyTitle();
    }
  }
}
