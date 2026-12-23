// Where things are kept.
//   Templates   this page's storage, so every session sees them. LUNA empties that storage when
//               an update of the Add On is installed, so each song also carries a copy, and the
//               first song opened after an update brings them back.
//   Progress    the song itself (LUNA session storage), so it travels with the session, plus
//               this page's storage every few seconds in case LUNA quits unexpectedly.

(() => {
  const ID = 'com.auricleaudio.sessiontimer', L = globalThis.TimerLogic;
  const read = (k) => { try { return JSON.parse(localStorage.getItem(`${ID}.${k}`)); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(`${ID}.${k}`, JSON.stringify(v)); } catch { /* full or blocked: the song still has it */ } };

  async function put(session, field, value) {
    const store = session.storage.context(ID);
    await store.load();
    if (store.value('timer', field).value === undefined) await store.add('timer', field, value);
    else await store.set('timer', field, value);
  }
  async function get(session, field) {
    const store = session.storage.context(ID);
    await store.load();
    return store.value('timer', field).value ?? null;
  }

  const songKey = (session) => session.sessionPackageUid.value || session.uid;

  globalThis.TimerStore = {
    ID, songKey,
    templates: () => read('templates') ?? [],
    saveTemplates(list) { write('templates', list); },
    /** The last currency and usual rate, to fill in next time. */
    payDefaults: () => read('pay') ?? {},
    savePayDefaults(d) { write('pay', d); },
    keepRun(key, run) { if (run) write(`run.${key}`, run); else localStorage.removeItem(`${ID}.run.${key}`); },
    async loadRun(session) {
      const inSong = await get(session, 'run').catch(() => null);
      return L.restore(L.newest(read(`run.${songKey(session)}`), inSong));
    },
    async saveToSong(session, run) {
      await put(session, 'run', run);
      const mine = read('templates');
      if (mine?.length) await put(session, 'templates', mine);
    },
    /** After an update this page's storage is empty: take the templates back from the song. */
    async recoverTemplates(session) {
      if (read('templates') !== null) return false;
      const copy = await get(session, 'templates').catch(() => null);
      if (!Array.isArray(copy) || !copy.length) return false;
      write('templates', copy.map(L.cleanTemplate).filter(Boolean));
      return true;
    },
  };
})();
