// The page. Rules live in logic.js, storage in store.js, the PDF in report.js.
//
// manifest.json sets run_hidden and keeps the page loaded when closed, so the clock goes on
// with the window shut. When a stage's time is up the page asks LUNA to show it again, but
// never in the middle of a recording: then it waits for the take to end.

const L = globalThis.TimerLogic, Store = globalThis.TimerStore, Report = globalThis.TimerReport;
const $ = (id) => document.getElementById(id);

let luna, session = null, songKey = null, run = null;
let offs = [];
let view = 'loading';      // loading | none | templates | edit | pay | timer | report
let draft = null;          // the template being edited
let payDraft = null;       // the pay being typed
let withPay = true;        // whether the report shows pay
let lastActivity = 0, lastUndo, lastTick = performance.now();
let askToShow = false;     // time is up and the window still has to be brought up
let bindCount = 0;

/** h('div.cls', { onclick }, ...children). Text is always set as text, never as HTML. */
function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) ((k.startsWith('aria') || k === 'role') ? el.setAttribute(k, v) : (el[k] = v));
  el.append(...children.filter((c) => c !== null && c !== undefined));
  return el;
}
const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
function notice(text) { $('notice').hidden = !text; setText($('notice'), text ?? ''); }
const songName = () => session?.name.value ?? '';

// Saving --------------------------------------------------------------------------------------
let songSave = Promise.resolve(), lastSongSave = 0;
/** Save now in this page; in the song too for a real change, or once a minute while it runs. */
function save(toSong = true) {
  if (!session || !run) return;
  run.savedAt = Date.now();
  Store.keepRun(songKey, run);
  if (!toSong && Date.now() - lastSongSave < 60000) return;
  lastSongSave = Date.now();
  const s = session, copy = structuredClone(run);
  songSave = songSave.then(() => Store.saveToSong(s, copy)).catch(() => { /* read-only or closing: the page copy stands */ });
}
/** A user action: change the run, save, redraw. */
function act(fn) { notice(null); fn(run); save(); render(); }

// Views ---------------------------------------------------------------------------------------
function show(next) { view = next; render(); }
function render() {
  const scroll = document.querySelector('.list')?.scrollTop ?? 0;
  setText($('song'), session ? songName() : L.NAME);
  $('pay').hidden = view !== 'timer';
  $('view').replaceChildren(...{ loading: viewLoading, none: viewNone, templates: viewTemplates, edit: viewEdit, pay: viewPay, timer: viewTimer, report: viewReport }[view]());
  const list = document.querySelector('.list');
  if (list && view !== 'templates') list.scrollTop = scroll;
  if (view === 'timer') layLine();
  renderOverlay();
  paintClock();
}
const viewLoading = () => [h('p', null, 'Connecting to LUNA…')];
const viewNone = () => [h('h2', null, 'Open a session to start'), h('p', null, 'Your checklist and times are kept with each LUNA session.'),
  h('footer', null, h('button', { onclick: () => show('templates') }, 'Edit templates'))];

function viewTemplates() {
  const strip = (t) => h('div.strip', { 'aria-hidden': 'true' }, ...t.stages.map((s) => { const i = h('i'); i.style.flex = `${s.minutes} 1 0`; return i; }));
  const row = (t) => h('div.tpl', null, h('div.row', null,
    h('div', null, t.name, h('small', null, `${t.stages.length} ${t.stages.length === 1 ? 'stage' : 'stages'}, ${L.duration(t.stages.reduce((m, s) => m + s.minutes, 0) * L.MIN)}`)),
    h('button.quiet', { onclick: () => edit(t), 'aria-label': `${t.builtIn ? 'Customise' : 'Edit'} ${t.name}` }, t.builtIn ? 'Customise' : 'Edit'),
    session ? h('button.primary', { onclick: () => load(t), 'aria-label': `Load ${t.name}` }, 'Load') : null), strip(t));
  const mine = Store.templates();
  return [
    h('h2', null, 'Choose a template'),
    h('div.list', null, ...mine.map(row), ...L.STARTERS.map(row)),
    h('footer', null, h('button', { onclick: () => edit({ name: '', stages: [{ name: '', minutes: 30 }] }) }, 'New template'), h('span.spacer'),
      run ? h('button.quiet', { onclick: () => show('timer') }, 'Back') : !session ? h('button.quiet', { onclick: () => show('none') }, 'Back') : null),
  ];
}
function load(t) {
  const start = () => { closeDialog(); const kept = run?.pay ?? null; run = L.newRun(t); run.pay = kept; save(); if (kept) show('timer'); else editPay(); };
  if (run && run.status !== 'finished' && run.startedAt) {
    dialog(`Replace ${run.templateName}?`, 'This session’s ticks and times are cleared. Save the report first if you want to keep them.',
      ['Go to report', () => { closeDialog(); show('report'); }, 'primary'], ['Replace', start], ['Cancel', closeDialog, 'quiet']);
  } else start();
}

function edit(t) {
  // Customising a starter makes a copy, so the starters are always there to go back to.
  draft = { id: t.builtIn ? null : t.id, name: t.builtIn ? `My ${t.name.toLowerCase()}` : t.name, stages: t.stages.map((s) => ({ ...s })) };
  show('edit');
}
function viewEdit() {
  const total = h('span', null);
  const paintTotal = () => setText(total, `Total ${L.duration(draft.stages.reduce((m, s) => m + (s.name.trim() ? L.clampMinutes(s.minutes) : 0), 0) * L.MIN) || '0 min'}`);
  const move = (i, d) => { const [s] = draft.stages.splice(i, 1); draft.stages.splice(i + d, 0, s); render(); };
  const add = () => { draft.stages.push({ name: '', minutes: 30 }); render(); const n = document.querySelectorAll('.stageName'); n[n.length - 1].focus(); n[n.length - 1].scrollIntoView({ block: 'nearest' }); };
  const rows = draft.stages.map((s, i) => h('div.edit', null,
    h('input.stageName', { value: s.name, placeholder: 'Stage name', maxLength: 80, 'aria-label': `Stage ${i + 1} name`, oninput: (e) => { s.name = e.target.value; paintTotal(); }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) add(); } }),
    h('input', { type: 'number', min: 1, max: 600, value: s.minutes, 'aria-label': `Stage ${i + 1} minutes`, oninput: (e) => { s.minutes = e.target.value; paintTotal(); } }),
    h('div.tools', null,
      h('button.quiet', { disabled: i === 0, onclick: () => move(i, -1), title: 'Move up', 'aria-label': 'Move up' }, '↑'),
      h('button.quiet', { disabled: i === draft.stages.length - 1, onclick: () => move(i, 1), title: 'Move down', 'aria-label': 'Move down' }, '↓'),
      h('button.quiet', { disabled: draft.stages.length === 1, onclick: () => { draft.stages.splice(i, 1); render(); }, title: 'Remove', 'aria-label': 'Remove stage' }, '×'))));
  paintTotal();
  const saveIt = () => {
    const clean = L.cleanTemplate(draft);
    if (!clean) return notice('Name at least one stage before saving.');
    notice(null);
    const list = Store.templates(), at = list.findIndex((t) => t.id === clean.id);
    if (at >= 0) list[at] = clean; else list.unshift(clean);
    Store.saveTemplates(list);
    if (session && run) save();
    show('templates');
  };
  const remove = () => dialog(`Delete ${draft.name || 'this template'}?`, 'Sessions already using it keep their checklist.',
    ['Delete', () => { closeDialog(); Store.saveTemplates(Store.templates().filter((t) => t.id !== draft.id)); show('templates'); }], ['Cancel', closeDialog, 'quiet']);
  return [
    h('input', { value: draft.name, placeholder: 'Template name', maxLength: 60, 'aria-label': 'Template name', oninput: (e) => { draft.name = e.target.value; } }),
    h('div.list', null, h('div.edit.editHead', null, h('span', null, 'Stage'), h('span', null, 'Minutes'), total), ...rows),
    h('footer', null, h('button', { onclick: add }, 'Add stage'), h('span.spacer'),
      draft.id ? h('button.quiet', { onclick: remove }, 'Delete') : null,
      h('button.quiet', { onclick: () => { notice(null); show('templates'); } }, 'Cancel'), h('button.primary', { onclick: saveIt }, 'Save')),
  ];
}

function editPay() {
  const last = Store.payDefaults(), p = run.pay;
  payDraft = { kind: p?.kind ?? 'fee', amount: p?.amount || '', currency: p?.currency ?? last.currency ?? L.currencyFor(navigator.language), usual: (p ? p.usual : last.usual) ?? '' };
  show('pay');
}
function viewPay() {
  const d = payDraft, free = d.kind === 'free';
  const choose = (kind) => () => { d.kind = kind; notice(null); render(); };
  const done = () => {
    const { pay, error } = L.cleanPay(d);
    if (error) return notice(error);
    notice(null); run.pay = pay;
    Store.savePayDefaults({ currency: pay.currency, usual: pay.usual });
    save(); show('timer');
  };
  const field = (key, placeholder) => h('input', { type: 'number', min: 0, step: 'any', value: d[key], placeholder, oninput: (e) => { d[key] = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') done(); } });
  const currency = h('select', { 'aria-label': 'Currency', onchange: (e) => { d.currency = e.target.value; } }, ...L.CURRENCIES.map((c) => h('option', { value: c, selected: c === d.currency }, c)));
  return [
    h('h2', null, 'What does this project pay?'),
    h('div.list.pay', null,
      h('div.choice', null, h('button', { onclick: choose('fee'), 'aria-pressed': String(!free) }, 'Paid'), h('button', { onclick: choose('free'), 'aria-pressed': String(free) }, 'Free labour')),
      free ? null : h('label', null, 'Fee for the whole project', h('div.pair', null, field('amount', '0'), currency)),
      h('label', null, 'Your usual hourly rate (optional)', free ? h('div.pair', null, field('usual', '0'), currency) : field('usual', '0')),
      h('p', null, free ? 'Your report shows the hours you gave and what they are worth at your usual rate.' : 'Your report breaks the fee down per hour and per day, and compares it with your usual rate.')),
    h('footer', null, run.pay ? h('button.quiet', { onclick: () => { run.pay = null; save(); show('timer'); } }, 'Remove pay') : null, h('span.spacer'),
      h('button.quiet', { onclick: () => { notice(null); show('timer'); } }, run.pay ? 'Cancel' : 'Skip'), h('button.primary', { onclick: done }, 'Save')),
  ];
}
/** One line for the pay button: the rate the project is on course for. */
function payLine() {
  const p = L.payFigures(run);
  if (!p) return 'Add pay';
  if (p.kind === 'free') return 'Free labour';
  return p.hourly === null ? L.money(p.amount, p.currency, navigator.language) : `${L.money(p.hourly, p.currency, navigator.language)} an hour`;
}

const SVG = 'http://www.w3.org/2000/svg';
function tick() {
  const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  for (const [k, v] of Object.entries({ width: 14, height: 14, viewBox: '0 0 14 14', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  path.setAttribute('d', 'M1.5 7.5 5.5 11.5 12.5 3'); svg.append(path);
  return svg;
}
function viewTimer() {
  const running = run.status === 'running', links = h('footer', null, h('button.quiet', { onclick: () => show('templates') }, 'Templates'), h('span.spacer'), h('button.quiet', { onclick: () => show('report') }, 'Report'));
  const line = h('div.list.line', { id: 'line' });
  if (run.status === 'finished') {
    const sum = L.summary(run);
    return [h('h2', null, `Finished in ${L.duration(sum.spent)}`), h('p', null, `${L.duration(sum.planned)} planned`), line,
      h('div.controls', null, h('button.primary', { onclick: () => show('report') }, 'See your report')), links];
  }
  return [line, h('div.controls', null,
    h('button.primary', { id: 'play', onclick: () => act(() => { if (running) L.pause(run); else { lastTick = performance.now(); L.play(run, Date.now()); } }) }, running ? 'Pause' : 'Play'),
    h('button', { onclick: () => act(L.moreTime), title: `Adds ${L.MORE_MINUTES} minutes to this stage` }, 'I need more time'),
    h('button.done', { onclick: () => act(() => L.complete(run, Date.now())), title: 'Tick this stage and go to the next' }, 'Done')), links];
}

// The timeline --------------------------------------------------------------------------------
const GAP = 3, ROW = 26, NOW = 96;
let now = null;   // the moving parts of the current stage's block
let lastShown = null;
/** Draw every stage as a block as long as its minutes, scaled to fill the space there is. */
function layLine() {
  const box = $('line');
  if (!box) return;
  const finished = run.status === 'finished', wide = box.clientWidth, lane = wide < 340 ? 64 : 84, x = 20 + lane + 14;
  const stages = run.stages.map((s, i) => ({ s, i, current: i === run.current && !finished, ms: s.doneAt ? s.spentMs : Math.max(s.limitMs, s.spentMs) }));
  const { heights, total } = L.lengths(stages.map((b) => ({ ms: b.ms, min: b.current ? NOW : ROW })), box.clientHeight - 4, GAP);
  const space = h('div.space');
  space.style.height = `${total}px`;
  now = null;
  let y = 2;
  for (const { s, i, current, ms } of stages) {
    const high = heights[i], block = h('div.block', { 'aria-hidden': 'true' });
    Object.assign(block.style, { top: `${y}px`, width: `${lane}px`, height: `${high}px`, backgroundSize: `220px, ${lane}px ${total + 4}px`, backgroundPosition: `0 ${-y}px, 0 ${-y}px` });
    const left = h('div.left');
    if (!s.doneAt) block.append(left);
    if (!s.doneAt && !current && !s.spentMs) block.style.background = 'none';
    // Where the stage was planned to end, when it ran longer or was given more time.
    if (ms > s.plannedMs + L.MIN / 2) { const plan = h('div.plan'); plan.style.top = `${Math.round((s.plannedMs / ms) * high)}px`; block.append(plan); }
    space.append(block);
    if (current) {
      const digits = h('div.digits', { id: 'digits', role: 'timer' }), text = h('div.now', null, h('div.name', { title: s.name }, s.name), digits), head = h('div.head', { 'aria-hidden': 'true' });
      Object.assign(text.style, { left: `${x}px`, top: `${y - 1}px` });
      head.style.width = `${lane + 20}px`;
      space.append(text, head);
      now = { left, head, digits, y, high, ms, room: wide - x - 20 };
    } else {
      if (s.spentMs) left.style.transform = `translateY(${Math.min(1, s.spentMs / ms) * high}px)`;
      const row = h(`div.label${s.doneAt ? '.done' : ''}`, null,
        s.doneAt ? h('button.check', { title: 'Reopen this stage', 'aria-label': `Reopen ${s.name}`, onclick: () => act(() => L.reopen(run, i)) }, tick()) : null,
        h('button.name', { disabled: !!s.doneAt, title: s.doneAt ? s.name : `Switch to ${s.name}`, onclick: () => act(() => L.select(run, i)) }, s.name),
        h('span.time', null, stageTime(s)));
      Object.assign(row.style, { left: `${x}px`, top: `${y}px` });
      space.append(row);
    }
    y += high + GAP;
  }
  const scroll = box.scrollTop;
  box.replaceChildren(space);
  box.scrollTop = scroll;
  if (now && lastShown !== run.current) box.scrollTop = Math.max(0, now.y - ROW * 2);
  lastShown = run.current;
}
/** "22 / 15 min" once there is time on a stage: used against planned. "45 min" before that. */
function stageTime(s) {
  const m = (ms) => Math.round(ms / L.MIN);
  return s.spentMs || s.doneAt ? `${m(s.spentMs)} / ${m(s.plannedMs)} min` : `${m(s.limitMs)} min`;
}
new ResizeObserver(() => { if (view === 'timer' && run) { layLine(); paintClock(); } }).observe(document.body);

function viewReport() {
  const box = h('div.preview', null), meta = () => ({ song: songName(), lang: navigator.language, now: Date.now(), showPay: withPay });
  Report.canvases(run, meta(), 2).then((pages) => { pages.forEach((c, i) => { c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Report page ${i + 1}`); }); box.replaceChildren(...pages); })
    .catch((e) => notice(`The report could not be drawn: ${e.message}`));
  const button = h('button.primary', null, 'Save PDF');
  // LUNA shows its Save dialog for a download that comes from a click. Build the file first, so
  // nothing slow sits between that click and the download.
  let url = null;
  const ready = Report.build(run, meta()).then((bytes) => { url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); });
  button.onclick = async () => {
    try {
      await ready;
      const a = h('a', { href: url, download: L.fileName(songName(), Date.now()) });
      document.body.append(a); a.click(); a.remove();
    } catch (e) { notice(`The PDF could not be made: ${e.message}`); }
  };
  return [box, h('footer', null, h('button.quiet', { onclick: () => show('timer') }, 'Back'), h('span.spacer'),
    run.pay ? h('label.withPay', { title: 'Turn off for a copy to send to a client' }, h('input', { type: 'checkbox', checked: withPay, onchange: (e) => { withPay = e.target.checked; render(); } }), 'Show pay') : null, button)];
}

// Dialogs -------------------------------------------------------------------------------------
let asking = null;
/** What another 15 minutes does to the hourly rate, said before it is taken. */
function moreCost() {
  const more = structuredClone(run); L.moreTime(more);
  const a = L.payFigures(run)?.hourly, b = L.payFigures(more)?.hourly, cash = (v) => L.money(v, run.pay.currency, navigator.language);
  return a && b && a !== b ? `${L.MORE_MINUTES} more minutes would take this job from ${cash(a)} to ${cash(b)} an hour.` : `You can add ${L.MORE_MINUTES} more minutes.`;
}
function dialog(title, text, ...buttons) { asking = { title, text, buttons }; renderOverlay(); }
function closeDialog() { asking = null; renderOverlay(); }
function renderOverlay() {
  const box = $('overlay');
  let d = asking;
  if (!d && run?.status === 'up') {
    const s = L.stageOf(run);
    const last = run.stages.every((st, i) => i === run.current || st.doneAt);
    d = { up: true, title: `Time’s up. Is ${s.name} done?`, text: moreCost(), buttons: [
      [last ? 'Done, finish' : 'Done, next stage', () => act(() => L.complete(run, Date.now())), 'primary'],
      ['I need more time', () => act(L.moreTime)]] };
  }
  const key = d ? `${d.title}|${d.text}` : '';
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.hidden = !d;
  box.classList.toggle('up', !!d?.up);
  if (!d) return box.replaceChildren();
  box.replaceChildren(h('div.dialog', { role: 'dialog', 'aria-label': d.title }, h('h2', null, d.title), h('p', null, d.text),
    h('div.controls', null, ...d.buttons.map(([label, fn, cls]) => h(`button${cls ? `.${cls}` : ''}`, { onclick: fn }, label)))));
}

// The clock -----------------------------------------------------------------------------------
function paintClock() {
  if (view !== 'timer' || !run) return;
  setText($('pay'), payLine());
  if (!now) return;
  const s = L.stageOf(run), text = L.clock(L.remaining(run)), at = Math.min(1, s.spentMs / now.ms) * now.high;
  setText(now.digits, text);
  now.digits.style.fontSize = `${Math.min(72, Math.floor(now.room / (text.length * 0.5)))}px`;
  now.digits.classList.toggle('idle', run.status !== 'running' && run.status !== 'up');
  now.left.style.transform = `translateY(${at}px)`;
  now.head.style.transform = `translateY(${now.y + at - 1}px)`;
}

const playingNow = () => session?.transport.playing.value === true;
const recordingNow = () => playingNow() && session.transport.recordEnabled.value === true;

let lastKeep = 0;
function onTick() {
  const now = performance.now(), dt = now - lastTick;
  lastTick = now;
  if (!run || !session) return;
  if (playingNow()) lastActivity = now;
  const before = run.status;
  const event = L.tick(run, dt, { active: now - lastActivity < L.ACTIVE_WINDOW, playing: playingNow(), recording: recordingNow() }, Date.now());
  if (event === 'slept') notice('Paused because the computer went to sleep.');
  if (event === 'up') askToShow = true;
  if (run.status !== before) { save(); render(); } else if (run.status === 'running' || run.status === 'up') {
    if (now - lastKeep > 5000) { lastKeep = now; save(false); }
    paintClock();
  }
  if (run.status !== 'up') askToShow = false;
  if (askToShow && !recordingNow()) { askToShow = false; bringUp(); }
}

/** Show this page if it is closed or covered. LUNA's command would close a window that is showing, so only when hidden. */
async function bringUp() {
  for (let i = 0; i < 2 && document.visibilityState === 'hidden' && run?.status === 'up'; i++) {
    try { if (await luna.gui.available()) await luna.gui.showAddOn(Store.ID); } catch { return; }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

// LUNA ----------------------------------------------------------------------------------------
async function bindSession() {
  const next = luna.sessions.current() ?? null;
  if (next && next === session) return;
  const mine = ++bindCount;
  if (run?.status === 'running') {
    L.pause(run); save();
    notice(`Paused in ${songName() || 'the last session'} because you switched session.`);
  }
  for (const off of offs) off();
  offs = [];
  session = null; run = null; asking = null;
  if (!next) return show('none');
  show('loading');
  await next.ready();
  await Store.recoverTemplates(next);
  const saved = await Store.loadRun(next);
  if (mine !== bindCount) return;   // the user moved on while this one loaded
  session = next; songKey = Store.songKey(next); run = saved;
  lastUndo = session.undoUid.value;
  lastActivity = -Infinity;
  offs.push(
    session.name.onChange(() => setText($('song'), songName())),
    session.undoUid.onChange(() => {
      const uid = session?.undoUid.value;
      if (uid === lastUndo) return;
      lastUndo = uid; lastActivity = performance.now();
      if (run) L.countEdit(run);
    }));
  show(run ? 'timer' : 'templates');
}

async function connect() {
  render();
  for (;;) {
    try { luna = await Luna.connect(); break; } catch { await new Promise((r) => setTimeout(r, 1500)); }
  }
  Luna.bindShortcuts(luna);
  await luna.sessions.ready();
  const rebind = () => bindSession().catch((e) => notice(`This session could not be read: ${e.message}`));
  luna.sessions.focused.onChange(rebind);
  luna.sessions.items.onChange(rebind);
  await rebind();
  // An interval, not animation frames: those stop while the window is closed.
  setInterval(onTick, 500);
}
$('pay').onclick = editPay;
connect();
