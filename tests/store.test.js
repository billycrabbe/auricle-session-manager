import { beforeEach, expect, it } from 'vitest';
import { Luna } from '@uaudio/luna-builder-sdk';
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
await import('../logic.js'); await import('../store.js');
const L = globalThis.TimerLogic, S = globalThis.TimerStore;
beforeEach(() => mem.clear());

async function song() {
  const engine = new Luna.MockEngine(); engine.addSession('s', { name: 'Song', tracks: ['Vox'] }); await engine.settled();
  const luna = await Luna.connect({ port_: engine.port() }); const session = await luna.session(); await session.ready();
  return session;
}
it('keeps progress in the song and prefers the newest copy', async () => {
  const s = await song(), run = L.newRun(L.STARTERS[0]);
  expect(await S.loadRun(s)).toBeNull();
  run.savedAt = 10; run.stages[0].spentMs = 5; await S.saveToSong(s, run);
  expect((await S.loadRun(s)).stages[0].spentMs).toBe(5);
  run.savedAt = 20; run.stages[0].spentMs = 9; S.keepRun(S.songKey(s), run);
  expect((await S.loadRun(s)).stages[0].spentMs).toBe(9);
  run.savedAt = 30; run.stages[0].spentMs = 11; await S.saveToSong(s, run);
  expect((await S.loadRun(s)).stages[0].spentMs).toBe(11);
});
it('brings templates back from the song after an update empties the page storage', async () => {
  const s = await song(), t = L.cleanTemplate({ name: 'Mine', stages: [{ name: 'A', minutes: 5 }] });
  S.saveTemplates([t]); await S.saveToSong(s, L.newRun(t)); mem.clear();
  expect(await S.recoverTemplates(s)).toBe(true); expect(S.templates()).toEqual([t]);
  S.saveTemplates([]); expect(await S.recoverTemplates(s)).toBe(false); // deleted on purpose stays deleted
});
