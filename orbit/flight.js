const $ = (id) => document.getElementById(id);

function element(tag, className, text) {
  const el = document.createElement(tag);

  if (className) {
    el.className = className;
  }

  if (text !== undefined) {
    el.textContent = text;
  }

  return el;
}

function button(className, label, run) {
  const b = element('button', className, label);

  b.addEventListener('click', run);

  return b;
}

function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');

  use.setAttribute('href', '#' + key);
  svg.append(use);

  return svg;
}

function dot(status) {
  const el = element('i', 'dot');

  el.style.setProperty('--state', states[status].color);

  return el;
}

function count(n, word) {
  return n + ' ' + word + (n === 1 ? '' : 's');
}

const examples = [
  [
    'Atlas',
    'Map the coastline',
    'Render terrain tiles',
    'Check route geometry',
    'Index place names',
    'Cache offline maps',
    'Build compass',
  ],
  [
    'Relay',
    'Trace event delivery',
    'Recover dropped frames',
    'Test reconnects',
    'Tune packet timing',
    'Watch the queue',
  ],
  ['Prism', 'Calibrate the palette', 'Compare shaders', 'Bake light maps', 'Export gradients'],
  ['Nimbus', 'Model cloud cover', 'Sample the wind', 'Forecast drift'],
  ['Helix', 'Sketch the waveform', 'Mix ambient loops', 'Route audio'],
  ['Ember', 'Trace the sparks', 'Blend smoke layers'],
  ['Vector', 'Measure the arc', 'Fit a spline'],
  ['Echo', 'Listen for a return'],
];
const exampleStates = 'wwbdiwwwdidwdiwwibdwwwddiw';

function showcase() {
  let i = 0;

  return examples.flatMap(([space, ...titles]) =>
    titles.map((title) => {
      const status = { w: 'working', b: 'blocked', d: 'done', i: 'idle' }[exampleStates[i]];
      const app = ['Codex', 'Claude', 'Codex', 'Claude', 'Claude'][i % 5];
      const at = Date.now() - [4000, 32000, 840000, 4000000, 67000][i % 5];

      i++;

      return {
        id: 'demo-' + i,
        address: 'sim-' + String(i).padStart(2, '0'),
        space,
        title,
        app,
        status,
        at,
      };
    })
  );
}

let rows = [];
let groups = [];
let current = null;
let selected = null;
const scene = new Galaxy($('map'), $('sky'), handleMap);

function updateRows(next) {
  rows = next;
  const order = groups.map((g) => g.name);
  const prior = groups.flatMap((g) => g.rows);
  const rank = new Map(prior.map((row, i) => [row.id, i]));
  const entries = new Map();

  for (const row of rows) {
    if (!entries.has(row.space)) {
      entries.set(row.space, []);
    }

    entries.get(row.space).push(row);
  }

  for (const space of entries.keys()) {
    if (!order.includes(space)) {
      order.push(space);
    }
  }

  // Keep the existing slots across refreshes, even when herd changes the recency order.
  if (source !== 'demo') {
    const position = (row) => rank.get(row.id) ?? rank.size;

    for (const members of entries.values()) {
      members.sort((a, b) => position(a) - position(b));
    }
  }

  groups = order
    .filter((name) => entries.has(name))
    .map((name, index) => ({
      id: 'space:' + name,
      name,
      rows: entries.get(name),
      index,
    }));

  if (current && !groups.some((g) => g.id === current)) {
    current = null;
  }

  scene.groups = groups;

  if (scene.destination !== current) {
    scene.select(current);
  }

  scene.draw();
  stats();
  refreshCatalog();
}

function visible() {
  return groups.find((g) => g.id === current)?.rows || rows;
}

function stats() {
  const list = visible();
  const name = groups.find((g) => g.id === current)?.name;

  $('crumb').hidden = !name;
  $('space-name').textContent = name || '';
  const caption = $('tour-caption');

  caption.classList.toggle('active', Boolean(name));
  caption.replaceChildren();

  if (name) {
    caption.append(element('strong', '', name), element('span', '', count(list.length, 'session')));
  }

  const numbers = $('numbers');

  numbers.replaceChildren();

  if (!name) {
    numbers.append(
      element('strong', '', groups.length),
      groups.length === 1 ? 'space' : 'spaces',
      element('i', '', '/')
    );
  }

  numbers.append(element('strong', '', list.length), list.length === 1 ? 'session' : 'sessions');
  const legend = $('legend');

  legend.replaceChildren();

  for (const [key, { name }] of Object.entries(states)) {
    const n = list.filter((row) => row.status === key).length;

    if (!n) {
      continue;
    }

    const item = element('span');

    item.append(dot(key), n + ' ' + name.toLowerCase());
    legend.append(item);
  }
}

function travel(id) {
  current = id;
  const group = groups.find((g) => g.id === id);

  if (group) {
    sound.arrive(group.index);
  }

  scene.select(id);
  stats();
  refreshCatalog();
}

const sound = new Instrument();
const native = window.webkit?.messageHandlers?.salvo;
const sources = {
  demo: ['Showcase', 'Fictional sessions'],
  herdr: ['Herdr', 'Live via herd'],
  rex: ['Rex', 'Live via herd'],
  tmux: ['tmux', 'Salvo sessions'],
};
let source = 'demo';
let generation = 0;
let poll = null;
let noticeTimer;
let toured = false;
let tourTimer;
let idleTimer;
let resumeTour = null;
let noticePersistent = false;

function notify(message, sticky = false) {
  clearTimeout(noticeTimer);
  const notice = $('notice');

  notice.hidden = !message;
  notice.textContent = message;
  noticePersistent = sticky;

  if (!sticky) {
    noticeTimer = setTimeout(() => {
      notice.hidden = true;
    }, 4300);
  }
}

function sourceMenu(open) {
  $('source').setAttribute('aria-expanded', String(open));
  const box = $('sources');

  box.hidden = !open;

  if (!open) {
    return;
  }

  box.replaceChildren();

  if (native) {
    for (const [id, [label, desc]] of Object.entries(sources)) {
      const pick = button('', '', () => switchSource(id));
      const text = element('span', '', label);

      text.append(element('small', '', desc));
      pick.append(text);

      if (source === id) {
        pick.append(icon('check'));
      }

      box.append(pick);
    }
  } else {
    const about = element(
      'p',
      '',
      'This showcase uses fictional sessions. To explore live sessions on macOS, run '
    );

    about.append(element('code', '', './salvo orbit'), '.');
    box.append(
      about,
      button('', 'Restart showcase', () => switchSource('demo'))
    );
  }

  if (innerWidth <= 680) {
    function option(text, action) {
      box.append(
        button('', text, () => {
          sourceMenu(false);
          action();
        })
      );
    }

    option(scene.paused ? 'Resume motion' : 'Pause motion', () => $('motion').click());
    option(sound.on ? 'Mute' : 'Enable sound', toggleAudio);
    option('How to fly', () => $('guide').click());
  }
}

async function bridge(action, id) {
  const reply = await native.postMessage({ action, source, id: id || '' });

  if (reply.error) {
    throw new Error(reply.error);
  }

  return reply;
}

async function refresh(manual = false) {
  if (source === 'demo') {
    return;
  }

  clearTimeout(poll);
  const turn = ++generation;

  $('refresh').disabled = true;

  try {
    const { sessions } = await bridge(manual ? 'refresh' : 'list');

    if (turn !== generation) {
      return;
    }

    updateRows(sessions);
    document.querySelector('.signal').style.setProperty('--state', states.working.color);

    if (noticePersistent) {
      notify('');
    }

    if (!sessions.length) {
      notify('No sessions in ' + sources[source][0] + '.', true);
    }
  } catch (error) {
    if (turn !== generation) {
      return;
    }

    const label = rows.length ? 'Showing the last update. ' : '';

    notify(label + error.message, true);
    document.querySelector('.signal').style.setProperty('--state', states.error.color);
  } finally {
    if (turn === generation) {
      $('refresh').disabled = false;
      poll = setTimeout(() => refresh(), 12000);
    }
  }
}

function switchSource(next, startTidy = false) {
  if (!Object.hasOwn(sources, next)) {
    return;
  }

  stopTour();
  sourceMenu(false);
  closePanel();
  clearTimeout(poll);
  generation++;
  source = next;
  demoCleared = false;
  tidyTitle();
  current = null;
  selected = null;
  scene.groups = [];
  groups = [];
  scene.select(null);
  scene.mark = null;
  $('query').value = '';
  $('refresh').disabled = false;
  $('source-name').textContent = sources[source][0];
  $('refresh').hidden = source === 'demo';
  document.querySelector('.signal').style.removeProperty('--state');

  if (source === 'demo') {
    notify('');
    updateRows(showcase());

    return;
  }

  updateRows([]);

  if (startTidy) {
    tidy();
  } else {
    notify('Connecting to ' + sources[source][0] + '…', true);
    refresh();
  }
}

function age(time) {
  if (!time) {
    return '';
  }

  const seconds = Math.max(0, (Date.now() - time) / 1000);

  if (seconds < 60) {
    return 'now';
  }

  if (seconds < 3600) {
    return Math.floor(seconds / 60) + 'm';
  }

  if (seconds < 86400) {
    return Math.floor(seconds / 3600) + 'h';
  }

  return Math.floor(seconds / 86400) + 'd';
}

function renderList() {
  const q = $('query').value.trim().toLowerCase();
  const list = $('rows');
  const filtered = groups.filter((g) => !current || current === g.id);
  const focused = document.activeElement?.dataset.row;
  const scroll = list.scrollTop;

  list.replaceChildren();
  let found = 0;

  for (const g of filtered) {
    const matches = g.rows.filter((r) =>
      [r.app, r.space, r.title, r.address, states[r.status].name].some((str) =>
        str.toLowerCase().includes(q)
      )
    );

    if (!matches.length) {
      continue;
    }

    const heading = button('group', '', () => {
      closePanel();
      travel(g.id);
    });

    heading.append(
      element('span', '', g.name),
      element('small', '', matches.length),
      icon('arrow')
    );
    heading.title = 'Fly to ' + g.name;
    list.append(heading);

    for (const r of matches) {
      const status = states[r.status].name;
      const b = button('row', '', () => inspect(r.id));
      const text = element('span');

      text.append(
        element('span', 'name', r.title),
        element('span', 'detail', r.app + ' · ' + status)
      );
      b.append(dot(r.status), text, element('time', '', age(r.at)));
      b.title = r.title;
      b.dataset.row = r.id;
      b.addEventListener('mouseenter', () => highlight(r.id));
      b.addEventListener('mouseleave', () => highlight(null));
      b.addEventListener('focus', () => highlight(r.id));
      b.addEventListener('blur', () => highlight(null));
      list.append(b);
      found++;
    }
  }

  const scope = $('scope');

  scope.replaceChildren(element('span', '', count(found, 'session') + (q ? ' found' : '')));

  if (current) {
    scope.append(button('', 'All spaces', () => travel(null)));
  }

  if (!found) {
    list.append(element('p', 'group', q ? 'No matching sessions.' : 'No sessions here.'));
  }

  if (focused) {
    Array.from(list.querySelectorAll('.row'))
      .find((el) => el.dataset.row === focused)
      ?.focus({ preventScroll: true });
  }

  list.scrollTop = scroll;
}

function highlight(id) {
  scene.mark = id;
  scene.draw();
}

function refreshCatalog() {
  if ($('panel').hidden) {
    return;
  }

  if (!selected) {
    renderList();
  } else {
    const r = rows.find((s) => s.id === selected);

    if (!r) {
      notify('That session left the map.');
      openPanel();
    } else {
      $('status-line').replaceChildren(dot(r.status), states[r.status].name, ' / ', r.app);
      $('row-title').textContent = r.title;
    }
  }
}

function showPanel() {
  $('panel').hidden = false;
  scene.panelOpen = true;
  $('tooltip').hidden = true;
  scene.draw();
}

function openPanel(search = false) {
  dismissReview();
  $('refresh').hidden = source === 'demo';
  stopTour();
  sourceMenu(false);
  selected = null;
  highlight(null);
  showPanel();
  $('index').setAttribute('aria-expanded', 'true');
  $('panel-name').textContent = 'Sessions';
  $('previous').hidden = true;
  $('catalog').hidden = false;
  $('inspect').hidden = true;
  $('inspect').replaceChildren();
  renderList();

  if (search) {
    $('query').focus();
    $('query').select();
  }
}

function closePanel(retainReview = false) {
  if (retainReview !== true) {
    dismissReview();
  }

  $('panel').hidden = true;
  scene.panelOpen = false;
  $('inspect').replaceChildren();
  $('index').setAttribute('aria-expanded', 'false');
  selected = null;
  highlight(null);
}

function inspect(id) {
  dismissReview();
  $('refresh').hidden = source === 'demo';
  const row = rows.find((s) => s.id === id);

  if (!row) {
    return;
  }

  stopTour();
  sourceMenu(false);
  selected = id;
  showPanel();
  $('index').setAttribute('aria-expanded', 'true');
  $('previous').hidden = false;
  $('panel-name').textContent = 'Session';
  $('catalog').hidden = true;
  const body = $('inspect');

  body.hidden = false;
  const status = element('div', 'status');

  status.id = 'status-line';
  const title = element('h3');

  title.id = 'row-title';
  const caption = element('p', '', row.space + '   ·   ' + row.address);
  const locate = button('outlined', 'Locate', () => {
    closePanel();
    const space = 'space:' + row.space;

    if (current !== space) {
      travel(space);
    }

    highlight(row.id);
  });

  locate.prepend(icon('home'));
  body.replaceChildren(status, title, caption, locate);
  refreshCatalog();
  highlight(id);

  if (source === 'demo') {
    return;
  }

  const output = element('pre');

  output.hidden = true;

  const act = async (action, control) => {
    output.hidden = false;
    output.textContent = action === 'read' ? 'Reading screen…' : 'Switching to session…';
    control.disabled = true;

    try {
      const result = await bridge(action, id);

      output.textContent = result.text || 'The screen is empty.';
    } catch (error) {
      output.textContent = error.message;
    } finally {
      control.disabled = false;
    }
  };

  if (source === 'tmux') {
    body.append(element('pre', '', 'salvo attach ' + row.grid));
  } else {
    const focus = button('outlined primary', 'Focus in ' + sources[source][0], () =>
      act('focus', focus)
    );

    focus.append(icon('arrow'));
    body.append(focus);
  }

  const read = button('outlined', 'View screen', () => act('read', read));

  body.append(read, output);
}

function fire() {
  scene.burst();
  sound.fire();
}

// Keep the live source visible. Only the fictional tour can fade to an unobstructed map.
function revealControls() {
  clearTimeout(idleTimer);
  document.body.classList.remove('tour-idle');

  if (toured && source === 'demo' && !scene.reduce) {
    idleTimer = setTimeout(() => document.body.classList.add('tour-idle'), 2650);
  }
}

for (const event of ['pointermove', 'pointerdown', 'keydown', 'focusin']) {
  document.addEventListener(event, () => {
    if (toured) {
      revealControls();
    }
  });
}

function stopTour() {
  clearTimeout(tourTimer);
  resumeTour = null;

  if (!toured) {
    return;
  }

  toured = false;
  revealControls();
  $('tour').setAttribute('aria-pressed', 'false');
  $('tour').title = 'Play guided tour (T)';
  $('tour').setAttribute('aria-label', 'Play tour');
  $('tour').replaceChildren(icon('play'), element('span', '', 'Play tour'));
}

function setPaused(value) {
  scene.paused = value;
  $('motion').replaceChildren(icon(value ? 'play' : 'pause'));
  $('motion').title = value ? 'Resume motion (P)' : 'Pause motion (P)';
  $('motion').setAttribute('aria-label', value ? 'Resume motion' : 'Pause motion');
  scene.draw();
}

function toggleTour() {
  if (toured) {
    stopTour();

    return;
  }

  if (groups.length === 0) {
    notify('Choose Showcase to explore the demo system.');

    return;
  }

  sourceMenu(false);
  closePanel();

  if (demoCleared) {
    restoreDemo();
  }

  setPaused(false);
  toured = true;
  revealControls();
  $('tour').setAttribute('aria-pressed', 'true');
  $('tour').title = 'Stop tour (T)';
  $('tour').setAttribute('aria-label', 'Stop tour');
  $('tour').replaceChildren(icon('stop'), element('span', '', 'Stop tour'));
  travel(null);
  let index = 0;

  const dive = () => {
    if (!groups.length) {
      stopTour();

      return;
    }

    travel(groups[index % groups.length].id);
    index++;
    tourTimer = setTimeout(() => {
      travel(null);
      tourTimer = setTimeout(() => {
        if (source === 'demo' && index % 3 === 1 && !scene.reduce) {
          startCollapse(demoTidyIds, 'demo');

          resumeTour = () => {
            tourTimer = setTimeout(() => {
              restoreDemo();
              tourTimer = setTimeout(dive, 3650);
            }, 1700);
          };
        } else {
          fire();
          tourTimer = setTimeout(dive, 3650);
        }
      }, 1200);
    }, 5600);
  };

  tourTimer = setTimeout(() => {
    fire();
    tourTimer = setTimeout(dive, 3650);
  }, 1050);
}

async function toggleAudio() {
  try {
    await sound.toggle();
    $('sound').setAttribute('aria-pressed', String(sound.on));
    $('sound').title = sound.on ? 'Mute (M)' : 'Enable sound (M)';
  } catch {
    notify('Audio is unavailable in this window.');
  }
}

async function fullScreen() {
  try {
    if (native) {
      await bridge('fullscreen');
    } else if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    notify('Use your browser’s full screen command.');
  }
}

function home() {
  stopTour();
  closePanel();
  sourceMenu(false);
  travel(null);
}

function handleMap(kind, item) {
  if (kind === 'progress') {
    return progress(item);
  }

  if (kind === 'cleared') {
    return finishCollapse();
  }

  if (tidying || cleanup) {
    return;
  }

  if (kind === 'hover') {
    const tip = $('tooltip');
    const row = rows.find((r) => r.id === item?.id);

    tip.hidden = !row;

    if (!row) {
      return;
    }

    tip.textContent = row.title + ' · ' + states[row.status].name;
    tip.style.left =
      clamp(item.x - tip.offsetWidth / 2, 10, innerWidth - tip.offsetWidth - 10) + 'px';
    tip.style.top = Math.max(12, item.y - tip.offsetHeight - 16) + 'px';

    return;
  }

  sourceMenu(false);

  if (kind !== 'burst') {
    stopTour();
  }

  if (kind === 'drag') {
    return;
  }

  if (kind === 'session') {
    $('tooltip').hidden = true;
    inspect(item.id);

    return;
  }

  if (!$('panel').hidden) {
    closePanel();

    return;
  }

  highlight(null);

  if (kind === 'space') {
    travel(item.id);
  }

  if (kind === 'home') {
    travel(null);
  }

  if (kind === 'burst') {
    fire();
  }
}

function escape() {
  if (review) {
    closePanel();

    return;
  }

  if ($('instructions').open) {
    return;
  }

  if (!$('sources').hidden) {
    sourceMenu(false);
  } else if (selected) {
    openPanel();
  } else if (!$('panel').hidden) {
    closePanel();
  } else if (toured) {
    stopTour();
  } else {
    home();
  }
}

$('query').addEventListener('input', () => {
  renderList();
  $('rows').scrollTop = 0;
});
$('query').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    $('rows').querySelector('.row')?.click();
  }
});

$('guide').onclick = () => {
  stopTour();
  $('instructions').showModal();
};

$('close-help').onclick = () => $('instructions').close();
$('index').onclick = () => openPanel(true);
$('brand').onclick = home;
$('out').onclick = home;

$('source').onclick = () => {
  stopTour();
  sourceMenu($('sources').hidden);
};

$('refresh').onclick = () => refresh(true);
$('previous').onclick = () => openPanel();
$('dismiss').onclick = closePanel;
$('tour').onclick = toggleTour;

$('motion').onclick = () => {
  stopTour();
  setPaused(!scene.paused);
};

$('sound').onclick = toggleAudio;
$('salvo').onclick = fire;
$('tidy').onclick = tidy;
$('fullscreen').onclick = fullScreen;
$('reset').onclick = home;
$('smaller').onclick = () => scene.magnify(-0.16);
$('larger').onclick = () => scene.magnify(0.16);
document.addEventListener('fullscreenchange', () => {
  $('fullscreen').replaceChildren(icon(document.fullscreenElement ? 'collapse' : 'expand'));
});
document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('.source-box')) {
    sourceMenu(false);
  }
});
document.addEventListener(
  'click',
  (event) => {
    const allowed =
      event.target.closest('#sound,#fullscreen,#cancel-plan') ||
      (toured && event.target.closest('#tour'));

    if ((cleanup || tidying) && !allowed) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  true
);
document.addEventListener('keydown', (event) => {
  if (cleanup || tidying) {
    if (event.key === 'Escape') {
      stopTour();
      $('cancel-plan')?.click();
    }

    return;
  }

  if (event.altKey || event.metaKey || event.ctrlKey || $('instructions').open) {
    return;
  }

  if (event.key === 'Escape') {
    escape();

    return;
  }

  if (event.target.tagName === 'INPUT') {
    return;
  }

  if (event.key === ' ' && event.target.matches('button:focus-visible')) {
    return;
  }

  const handlers = {
    '/': () => openPanel(true),
    '?': () => $('guide').click(),
    ' ': fire,
    0: home,
    '+': () => $('larger').click(),
    '=': () => $('larger').click(),
    '-': () => $('smaller').click(),
    f: fullScreen,
    p: () => $('motion').click(),
    m: toggleAudio,
    t: toggleTour,
    d: tidy,
  };
  const handler = handlers[event.key.toLowerCase()];

  if (!handler) {
    return;
  }

  event.preventDefault();

  if (!event.repeat) {
    handler();
  }
});

setPaused(scene.paused);

if (native) {
  document.body.classList.add('native');
  bridge('start')
    .then(({ backend, tidy }) => switchSource(backend, tidy))
    .catch((err) => notify(err.message, true));
} else {
  switchSource('demo');
}
