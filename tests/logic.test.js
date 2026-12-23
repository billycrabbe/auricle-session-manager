import { describe, expect, it } from 'vitest';
await import('../logic.js');
const L = globalThis.TimerLogic, MIN = L.MIN;
const T0 = new Date(2026, 11, 24, 23, 0).getTime();
const work = { active: true, playing: false, recording: false }, away = { active: false, playing: false, recording: false };
const make = () => L.newRun({ id: 'x', name: 'Mix', stages: [{ name: 'A', minutes: 1 }, { name: 'B', minutes: 2 }, { name: 'C', minutes: 3 }] });
function go(run, ms, seen = work, now = T0) { let last = null; for (let t = 0; t < ms; t += 500) last = L.tick(run, 500, seen, now + t) ?? last; return last; }

describe('the clock', () => {
  it('counts only while running and asks when time is up', () => {
    const r = make();
    go(r, 5000); expect(r.stages[0].spentMs).toBe(0);
    L.play(r, T0); expect(go(r, MIN)).toBe('up');
    expect(r.status).toBe('up'); expect(L.clock(L.remaining(r))).toBe('00:00');
  });
  it('gives a full 15 minutes after time is up, whatever the overrun', () => {
    const r = make(); L.play(r, T0); go(r, MIN); go(r, 30000);
    expect(r.stages[0].spentMs).toBe(90000);          // still working: counted
    go(r, 60000, away); expect(r.stages[0].spentMs).toBe(90000); // away: not counted
    L.moreTime(r);
    expect(r.status).toBe('running'); expect(L.clock(L.remaining(r))).toBe('15:00'); expect(r.stages[0].extensions).toBe(1);
  });
  it('adds 15 minutes early without starting a paused clock', () => {
    const r = make(); L.moreTime(r);
    expect(r.status).toBe('ready'); expect(L.remaining(r)).toBe(16 * MIN);
  });
  it('does not log sleep as work', () => {
    const r = make(); L.play(r, T0);
    expect(L.tick(r, 3600000, work, T0)).toBe('slept');
    expect(r.status).toBe('paused'); expect(r.stages[0].spentMs).toBe(0);
  });
});

describe('stages', () => {
  it('ticks a stage and waits for Play on the next', () => {
    const r = make(); L.play(r, T0); L.complete(r, T0);
    expect(r.current).toBe(1); expect(r.status).toBe('ready');
  });
  it('wraps to skipped stages, then finishes; reopening makes it current', () => {
    const r = make(); L.select(r, 2); L.complete(r, T0); expect(r.current).toBe(0);
    L.complete(r, T0); L.complete(r, T0); expect(r.status).toBe('finished');
    L.moreTime(r); L.complete(r, T0); expect(r.status).toBe('finished');
    L.reopen(r, 2); expect(r.current).toBe(2); expect(r.status).toBe('ready');
  });
  it('pauses a clock that was running when LUNA quit, and keeps the question if time was up', () => {
    const r = make(); L.play(r, T0); expect(L.restore(r).status).toBe('paused');
    go(r, MIN); expect(L.restore(r).status).toBe('up');
    expect(L.restore(null)).toBeNull(); expect(L.restore({ v: 1, stages: [] })).toBeNull();
  });
});

describe('templates and numbers', () => {
  it('cleans what the user typed', () => {
    const t = L.cleanTemplate({ name: '  ', stages: [{ name: ' Vox ', minutes: '12.4' }, { name: '', minutes: 5 }, { name: 'X', minutes: '' }] });
    expect(t.name).toBe('Untitled'); expect(t.stages).toEqual([{ name: 'Vox', minutes: 12 }, { name: 'X', minutes: 1 }]);
    expect(L.cleanTemplate({ stages: [{ name: ' ' }] })).toBeNull();
  });
  it('summarises plan against actual, days and activity', () => {
    const r = make(); L.play(r, T0); go(r, MIN, { active: true, playing: true, recording: false }); L.moreTime(r);
    go(r, 2 * MIN, { active: true, playing: true, recording: true }); L.countEdit(r); L.complete(r, T0);
    L.countEdit(r); // not running: ignored
    L.play(r, T0); go(r, MIN, away, T0 + 2 * 3600000); L.complete(r, T0);
    const s = L.summary(r);
    expect(s).toMatchObject({ planned: 6 * MIN, spent: 4 * MIN, done: 2, extraMs: 15 * MIN, playing: MIN, recording: 2 * MIN, edits: 1, active: 3 * MIN, activeShare: 0.75, onTime: 1 });
    expect(s.mostOver).toEqual({ name: 'A', ms: 2 * MIN }); expect(s.mostUnder).toEqual({ name: 'B', ms: -MIN });
    expect(s.days.map(([d]) => d)).toEqual(['2026-12-24', '2026-12-25']);
  });
  it('writes times and file names', () => {
    expect(L.clock(3661000)).toBe('1:01:01'); expect(L.duration(90 * MIN)).toBe('1 h 30 min'); expect(L.duration(20000)).toBe('<1 min');
    expect(L.difference(-5 * MIN)).toBe('5 min under'); expect(L.fileName('A/B: "mix"', T0)).toBe('A B mix - session report 2026-12-24.pdf');
  });
});

describe('pay', () => {
  const H = L.HOUR;
  const job = (pay) => { const r = L.newRun({ id: 'x', name: 'Mix', stages: [{ name: 'A', minutes: 120 }, { name: 'B', minutes: 60 }] }); r.pay = pay; return r; };
  it('checks what was typed', () => {
    expect(L.cleanPay({ kind: 'fee', amount: '', currency: 'GBP' }).error).toBeTruthy();
    expect(L.cleanPay({ kind: 'fee', amount: '-5', currency: 'GBP' }).error).toBeTruthy();
    expect(L.cleanPay({ kind: 'fee', amount: '450.555', currency: 'XXX', usual: '' }).pay).toEqual({ kind: 'fee', amount: 450.56, currency: 'GBP', usual: null });
    expect(L.cleanPay({ kind: 'free', currency: 'USD', usual: '50' }).pay).toEqual({ kind: 'free', amount: 0, currency: 'USD', usual: 50 });
    expect(L.payFigures(job(null))).toBeNull(); expect(L.payFigures(job(undefined))).toBeNull(); // runs saved before pay existed
  });
  it('does not flatter an unfinished project, and settles on the real rate', () => {
    const r = job({ kind: 'fee', amount: 300, currency: 'GBP', usual: 100 });
    expect(L.payFigures(r)).toMatchObject({ hourly: 100, plannedHourly: 100, perDay: null });
    r.stages[0].spentMs = H; expect(L.payFigures(r).hourly).toBe(100);             // an hour in: still on course for 3 h
    r.stages[0].spentMs = 5 * H; expect(L.payFigures(r).hourly).toBe(50);          // 3 h over: on course for 6 h
    r.stages[0].doneAt = r.stages[1].doneAt = 1; r.stages[1].spentMs = H; r.status = 'finished'; r.days = { a: 4 * H, b: 2 * H, c: 0 };
    expect(L.payFigures(r)).toMatchObject({ hourly: 50, perDay: 150, days: 2, againstUsual: -50 });
  });
  it('values free labour at the usual rate and never divides by nothing', () => {
    const r = job({ kind: 'free', amount: 0, currency: 'GBP', usual: 40 }); r.stages[0].spentMs = 1.5 * H;
    expect(L.payFigures(r)).toMatchObject({ hourly: null, perDay: null, given: 60 });
    const q = job({ kind: 'fee', amount: 300, currency: 'GBP', usual: null }); q.stages.forEach((s) => { s.doneAt = 1; }); q.status = 'finished';
    expect(L.payFigures(q).hourly).toBeNull();
  });
  it('writes money', () => {
    expect(L.money(450, 'GBP', 'en-GB')).toBe('£450'); expect(L.money(61.5, 'GBP', 'en-GB')).toBe('£61.50'); expect(L.money(1234.56, 'USD', 'en-US')).toBe('$1,235');
    expect(L.currencyFor('en-GB')).toBe('GBP'); expect(L.currencyFor('en-US')).toBe('USD'); expect(L.currencyFor('de-DE')).toBe('EUR');
  });
});

it('timeline blocks fill the room, keep their proportions and never drop below their least height', () => {
  const MIN = L.MIN, b = (m, min = 26) => ({ ms: m * MIN, min });
  const fit = L.lengths([b(15), b(30), b(60, 96), b(45)], 400, 3);
  expect(fit.total).toBeLessThanOrEqual(400);
  expect(fit.total).toBeGreaterThan(390);
  expect(fit.heights[3] / fit.heights[1]).toBeCloseTo(1.5, 1);
  expect(L.lengths([b(5), b(5)], 900, 3).heights).toEqual([26, 26]);       // short plans stay short
  expect(L.lengths(Array(30).fill(b(10)), 200, 3).total).toBe(30 * 26 + 29 * 3); // too many: scroll
});

it('asking for more time lowers the rate at once', () => {
  const r = make(); r.pay = L.cleanPay({ kind: 'fee', amount: '6', currency: 'GBP', usual: '' }).pay;
  expect(L.payFigures(r).hourly).toBeCloseTo(60);
  L.moreTime(r);
  expect(L.payFigures(r).hourly).toBeCloseTo(6 / (21 / 60));
});
