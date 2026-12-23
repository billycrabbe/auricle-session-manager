// Session Timer: the plan, the clock and the numbers. No DOM and no LUNA here, so every rule
// can be tested. Times are milliseconds unless the name says minutes.
//
// A run is one song's checklist. Its status is one of:
//   ready     the current stage waits for Play (also between stages, so there is room for a break)
//   running   the clock counts
//   paused    stopped by the user, by switching session or by the computer sleeping
//   up        the stage's time is used up; waiting for "complete" or "I need more time"
//   finished  every stage is ticked

(() => {
  const NAME = 'Session Manager'; // working name; the only other places are manifest.json and README.md
  const MIN = 60000, HOUR = 60 * MIN;
  const MORE_MINUTES = 15;
  // Play, record or edit in LUNA keeps the user "hands-on" for this long afterwards.
  const ACTIVE_WINDOW = 2 * MIN;
  // A longer gap between ticks means the computer slept. That time is not work.
  const SLEEP_GAP = 30000;

  const starter = (id, name, stages) => ({ id, name, builtIn: true, stages: stages.map(([n, minutes]) => ({ name: n, minutes })) });
  const STARTERS = [
    starter('starter-mixing', 'Mixing', [['Session prep', 15], ['Static balance', 30], ['EQ and compression', 60], ['Vocals', 45], ['Space and effects', 30], ['Automation', 45], ['Reference check', 15], ['Final checks and print', 20]]),
    starter('starter-songwriting', 'Songwriting', [['Idea and references', 15], ['Chords and groove', 30], ['Melody', 30], ['Lyrics', 45], ['Song structure', 20], ['Rough demo', 40]]),
    starter('starter-producing', 'Producing', [['Sketch the idea', 30], ['Drums', 45], ['Bass', 30], ['Chords and melodic parts', 60], ['Sound design', 45], ['Arrangement', 45], ['Rough mix', 30]]),
    starter('starter-recording', 'Recording', [['Setup and mic placement', 30], ['Levels and headphone mix', 15], ['Main takes', 60], ['Overdubs', 45], ['Comping', 30], ['Tidy and back up', 10]]),
  ];

  const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const clampMinutes = (v) => Math.min(600, Math.max(1, Math.round(Number(v) || 0)));

  /** A template safe to save: trimmed names, whole minutes, empty rows dropped. null if nothing is left. */
  function cleanTemplate(t) {
    const stages = (t.stages ?? [])
      .map((s) => ({ name: String(s.name ?? '').trim().slice(0, 80), minutes: clampMinutes(s.minutes) }))
      .filter((s) => s.name);
    if (!stages.length) return null;
    return { id: t.id || newId(), name: String(t.name ?? '').trim().slice(0, 60) || 'Untitled', stages };
  }

  function dayKey(now) {
    const d = new Date(now), p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function newRun(template) {
    return {
      v: 1, templateId: template.id, templateName: template.name, status: 'ready', current: 0,
      startedAt: null, lastWorkedAt: null, savedAt: 0, days: {}, pay: null,
      stages: template.stages.map((s) => ({
        name: s.name, plannedMs: s.minutes * MIN, limitMs: s.minutes * MIN, extensions: 0,
        spentMs: 0, activeMs: 0, playMs: 0, recordMs: 0, edits: 0, doneAt: null,
      })),
    };
  }

  const stageOf = (run) => run.stages[run.current];
  const remaining = (run) => stageOf(run).limitMs - stageOf(run).spentMs;

  function play(run, now) {
    if (run.status !== 'ready' && run.status !== 'paused') return;
    run.startedAt ??= now;
    run.status = remaining(run) > 0 ? 'running' : 'up';
  }
  function pause(run) {
    if (run.status === 'running') run.status = 'paused';
  }

  /**
   * Advance the clock by `dt`. `seen` says what LUNA is doing: { active, playing, recording }.
   * Returns 'up' when the stage's time has just run out, 'slept' when the gap was a sleep.
   * While the time's-up question waits, time counts only if the user is still working in LUNA,
   * so walking away from the computer is not logged as work.
   */
  function tick(run, dt, seen, now) {
    if (run.status !== 'running' && run.status !== 'up') return null;
    if (dt > SLEEP_GAP) {
      if (run.status === 'running') { run.status = 'paused'; return 'slept'; }
      return null;
    }
    if (run.status === 'up' && !seen.active) return null;
    const s = stageOf(run), day = dayKey(now);
    s.spentMs += dt;
    if (seen.active) s.activeMs += dt;
    if (seen.recording) s.recordMs += dt;
    else if (seen.playing) s.playMs += dt;
    run.days[day] = (run.days[day] ?? 0) + dt;
    run.lastWorkedAt = now;
    if (run.status === 'running' && s.spentMs >= s.limitMs) { run.status = 'up'; return 'up'; }
    return null;
  }

  function countEdit(run) {
    if (run.status === 'running' || run.status === 'up') stageOf(run).edits++;
  }

  /** +15 minutes. After time is up the clock restarts at a full 15:00, whatever the overrun was. */
  function moreTime(run) {
    if (run.status === 'finished') return;
    const s = stageOf(run);
    s.extensions++;
    s.limitMs = Math.max(s.limitMs, s.spentMs) + MORE_MINUTES * MIN;
    if (run.status === 'up') run.status = 'running';
  }

  /** Tick the current stage and line up the next open one. It waits for Play. */
  function complete(run, now) {
    if (run.status === 'finished') return;
    stageOf(run).doneAt = now;
    const n = run.stages.length;
    for (let k = 1; k <= n; k++) {
      const i = (run.current + k) % n;
      if (!run.stages[i].doneAt) { run.current = i; run.status = 'ready'; return; }
    }
    run.status = 'finished';
  }

  /** Move to another open stage. It waits for Play. */
  function select(run, i) {
    if (!run.stages[i] || run.stages[i].doneAt || i === run.current && run.status !== 'finished') return;
    run.current = i;
    run.status = 'ready';
  }
  /** Untick a stage. If everything was finished, it becomes the current one. */
  function reopen(run, i) {
    if (!run.stages[i]) return;
    run.stages[i].doneAt = null;
    if (run.status === 'finished') { run.current = i; run.status = 'ready'; }
  }

  /** A saved run as it should come back: a clock that was running when LUNA quit is paused. */
  function restore(saved) {
    if (!saved || saved.v !== 1 || !Array.isArray(saved.stages) || !saved.stages.length) return null;
    const run = structuredClone(saved);
    if (run.status === 'running') run.status = 'paused';
    if (!run.stages[run.current]) run.current = 0;
    return run;
  }
  const newest = (a, b) => (!a ? b : !b ? a : (b.savedAt ?? 0) > (a.savedAt ?? 0) ? b : a);

  /** Everything the report shows. */
  function summary(run) {
    const sum = (k) => run.stages.reduce((t, s) => t + s[k], 0);
    const spent = sum('spentMs'), done = run.stages.filter((s) => s.doneAt);
    // "Over" compares only finished stages: a stage still open has not used its time yet.
    const overs = done.filter((s) => s.spentMs > 0).map((s) => ({ name: s.name, ms: s.spentMs - s.plannedMs }));
    const byOver = [...overs].sort((a, b) => b.ms - a.ms);
    return {
      planned: sum('plannedMs'), spent, done: done.length, total: run.stages.length,
      extensions: sum('extensions'), extraMs: sum('extensions') * MORE_MINUTES * MIN,
      active: sum('activeMs'), activeShare: spent ? sum('activeMs') / spent : null,
      playing: sum('playMs'), recording: sum('recordMs'), edits: sum('edits'),
      onTime: overs.filter((o) => o.ms <= MIN / 2).length, timed: overs.length,
      mostOver: byOver[0]?.ms >= MIN ? byOver[0] : null,
      mostUnder: byOver.at(-1)?.ms <= -MIN ? byOver.at(-1) : null,
      days: Object.entries(run.days).sort(([a], [b]) => (a < b ? -1 : 1)),
    };
  }

  // Pay -------------------------------------------------------------------------------------
  const CURRENCIES = ['GBP', 'USD', 'EUR', 'CAD', 'AUD', 'NZD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'INR', 'BRL', 'MXN', 'ZAR'];
  const REGION_CURRENCY = { GB: 'GBP', US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD', JP: 'JPY', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', IN: 'INR', BR: 'BRL', MX: 'MXN', ZA: 'ZAR' };
  const currencyFor = (lang) => REGION_CURRENCY[/-([A-Z]{2})\b/.exec(lang ?? '')?.[1]] ?? (/^(de|fr|es|it|nl|pt|fi|el|ie)/.test(lang ?? '') ? 'EUR' : 'GBP');

  /** What the user typed as pay, made safe. Returns { pay } or { error }. `usual` is their normal hourly rate, optional. */
  function cleanPay({ kind, amount, currency, usual }) {
    const number = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null; };
    const base = { kind, currency: CURRENCIES.includes(currency) ? currency : 'GBP', usual: number(usual) };
    if (kind === 'free') return { pay: { ...base, amount: 0 } };
    const fee = number(amount);
    return fee ? { pay: { ...base, kind: 'fee', amount: fee } } : { error: 'Enter the fee, or choose free labour.' };
  }

  /**
   * What the work pays. Until every stage is ticked, fee ÷ hours so far would look far too good,
   * so the hourly rate uses the hours the project is on course for: time worked plus what is
   * left of the plan. Once finished that is simply the time worked. null when no pay is set.
   */
  function payFigures(run) {
    const p = run.pay;
    if (!p) return null;
    const spent = run.stages.reduce((t, s) => t + s.spentMs, 0), planned = run.stages.reduce((t, s) => t + s.plannedMs, 0);
    const left = run.stages.reduce((t, s) => t + (s.doneAt ? 0 : Math.max(0, s.limitMs - s.spentMs)), 0);
    const finished = run.status === 'finished', course = spent + left, days = Object.values(run.days).filter((ms) => ms > 0).length;
    const rate = (ms) => (p.kind === 'fee' && ms >= MIN ? p.amount / (ms / HOUR) : null);
    const hourly = rate(course);
    return {
      ...p, finished, spent, course, planned, days, hourly, plannedHourly: rate(planned),
      perDay: p.kind === 'fee' && days ? p.amount / days : null,
      againstUsual: hourly !== null && p.usual ? hourly - p.usual : null,
      given: p.kind === 'free' && p.usual ? p.usual * (spent / HOUR) : null,
    };
  }
  function money(value, currency, lang) {
    const whole = Math.abs(value) >= 1000 || Number.isInteger(Math.round(value * 100) / 100);
    return new Intl.NumberFormat(lang, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...(whole ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : {}) }).format(value);
  }

  // Text ------------------------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  /**
   * Heights for blocks as long as their time, filling `room` pixels: [{ ms, min }] with `min` the
   * least height each can have. When even those do not fit, the total is taller than the room.
   */
  function lengths(blocks, room, gap) {
    const space = room - gap * (blocks.length - 1), sum = (k) => blocks.reduce((t, b) => t + Math.max(b.min, b.ms * k), 0);
    let lo = 0, hi = 3 / MIN;   // never more than 3 pixels a minute, so short plans do not look long
    if (sum(hi) > space) for (let n = 0; n < 40; n++) { const k = (lo + hi) / 2; if (sum(k) > space) hi = k; else lo = k; } else lo = hi;
    const heights = blocks.map((b) => Math.floor(Math.max(b.min, b.ms * lo)));
    return { heights, total: heights.reduce((a, b) => a + b, 0) + gap * (blocks.length - 1) };
  }

  function clock(ms) {
    const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600);
    return (h ? `${h}:${pad(Math.floor(t / 60) % 60)}` : pad(Math.floor(t / 60))) + ':' + pad(t % 60);
  }
  function duration(ms) {
    const m = Math.round(ms / MIN);
    if (m === 0 && ms > 0) return '<1 min';
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${pad(m % 60)} min` : ''}`;
  }
  function difference(ms) {
    if (Math.abs(ms) < MIN / 2) return 'on time';
    return `${duration(Math.abs(ms))} ${ms > 0 ? 'over' : 'under'}`;
  }
  const fileName = (song, now) => `${(song || 'Session').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Session'} - session report ${dayKey(now)}.pdf`;

  globalThis.TimerLogic = { lengths,
    NAME, MIN, HOUR, CURRENCIES, currencyFor, cleanPay, payFigures, money, MORE_MINUTES, ACTIVE_WINDOW, SLEEP_GAP, STARTERS, newId, cleanTemplate, clampMinutes, newRun, stageOf, remaining,
    play, pause, tick, countEdit, moreTime, complete, select, reopen, restore, newest, summary, clock, duration, difference, dayKey, fileName,
  };
})();
