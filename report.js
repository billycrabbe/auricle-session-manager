// The report: pages drawn on a canvas, then wrapped as a PDF. The same drawing is the on-screen
// preview, so what you see is what you save. Drawing rather than PDF text means any stage or
// song name works in any language, with the auricle fonts, and with no library to ship.
// meta: { song, lang, now, logo (a loaded image), showPay }

(() => {
  const L = globalThis.TimerLogic;
  const INK = '#111111', MUTED = '#6b6b6b', RULE = '#e6e6e6', PLAN = '#d9d9d9', GOOD = '#7a5cf0', OVER = '#ff6d42', OVERTEXT = '#c23f17', PAPER = '#ffffff';
  const M = 48;
  // US Letter where it is the norm, else A4. Points, 72 to the inch.
  const pageSize = (lang) => (/-(US|CA|MX|PH)$/i.test(lang ?? '') ? { w: 612, h: 792 } : { w: 595, h: 842 });

  function fit(ctx, text, width) {
    if (ctx.measureText(text).width <= width) return text;
    const chars = [...text];
    while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
    return chars.join('').trimEnd() + '…';
  }

  /** Returns an array of functions, each drawing one page on a context scaled to points. */
  function layout(run, meta, size) {
    const s = L.summary(run), W = size.w - M * 2, ROW = 26;
    const date = (t) => new Date(t).toLocaleDateString(meta.lang, { day: 'numeric', month: 'long', year: 'numeric' });
    const text = (ctx, str, x, y, font, color = INK, align = 'left', width) => {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align;
      ctx.fillText(width ? fit(ctx, str, width) : str, x, y);
    };
    const F = (size_, weight = 400) => `${weight} ${size_}px HostGroteskAuricle, -apple-system, Helvetica, sans-serif`;
    const mono = (size_) => `${size_}px GeistMono, Menlo, monospace`;
    const rule = (ctx, y) => { ctx.fillStyle = RULE; ctx.fillRect(M, y, W, 0.75); };

    const pay = meta.showPay === false ? null : L.payFigures(run);
    const cash = (v) => L.money(v, pay.currency, meta.lang);
    // Four figures in a row: [label, value, note]
    const figures = (ctx, cells, y) => cells.forEach(([label, value, note, color], i) => {
      const cw = W / 4, x = M + cw * i;
      text(ctx, label, x, y, mono(8), MUTED);
      text(ctx, value, x, y + 24, F(20, 500), color ?? INK, 'left', cw - 10);
      text(ctx, note, x, y + 40, F(9), MUTED, 'left', cw - 10);
    });
    const payCells = () => {
      const days = `${pay.days} ${pay.days === 1 ? 'day' : 'days'}`;
      if (pay.kind === 'free') return [
        ['PROJECT', 'Free labour', 'no fee for this one'],
        ['TIME GIVEN', L.duration(pay.spent), `over ${days}`],
        ['WORTH', pay.given === null ? '–' : cash(pay.given), pay.usual ? `at your usual ${cash(pay.usual)} an hour` : 'add your usual rate to see this'],
      ];
      return [
        ['PROJECT', cash(pay.amount), 'agreed fee'],
        ['PER HOUR', pay.hourly === null ? '–' : cash(pay.hourly), pay.finished ? `over ${L.duration(pay.spent)} worked` : `on course for ${L.duration(pay.course)}`],
        ['PER DAY', pay.perDay === null ? '–' : cash(pay.perDay), pay.days ? `${days} worked${pay.finished ? '' : ' so far'}` : 'no days worked yet'],
        pay.usual ? ['YOUR USUAL RATE', cash(pay.usual), pay.againstUsual === null ? 'an hour' : Math.abs(pay.againstUsual) < 0.5 ? 'this project matches it' : `${cash(Math.abs(pay.againstUsual))} ${pay.againstUsual > 0 ? 'less' : 'more'} than this job`]
          : ['PLANNED RATE', pay.plannedHourly === null ? '–' : cash(pay.plannedHourly), 'an hour, if on plan'],
      ];
    };
    const HEAD = 140, PAY_H = 74;
    const header = (ctx) => {
      const G = globalThis.AuricleGlow;
      G.paint(ctx, 0, 0, size.w, HEAD, [[G.VIOLET, 0.62, 1.15, 0.34], [G.MAGENTA, 0.82, 1.05, 0.26, 0.8], [G.ORANGE, 1.02, 0.75, 0.3]], 0.09);
      if (meta.logo) ctx.drawImage(meta.logo, M, 28, 24 * meta.logo.width / meta.logo.height, 24);
      text(ctx, meta.song || 'Untitled session', M, 98, F(30, 500), '#ffffff', 'left', W * 0.86);
      const from = run.startedAt ? date(run.startedAt) : date(meta.now), to = run.lastWorkedAt ? date(run.lastWorkedAt) : from;
      text(ctx, `${run.templateName}, ${from === to ? from : `${from} to ${to}`}`, M, 118, F(11), 'rgba(255,255,255,0.78)', 'left', W);
      if (pay) { figures(ctx, payCells(), HEAD + 24); rule(ctx, HEAD + PAY_H); }
      const y = HEAD + (pay ? PAY_H : 0);
      figures(ctx, [
        ['TIME WORKED', L.duration(s.spent), `${L.duration(s.planned)} planned`],
        ['STAGES DONE', `${s.done} of ${s.total}`, s.timed ? `${s.onTime} within plan` : 'none finished yet'],
        ['EXTRA TIME', s.extensions ? L.duration(s.extraMs) : 'None', s.extensions ? `asked for ${s.extensions} ${s.extensions === 1 ? 'time' : 'times'}` : 'none asked for'],
        ['HANDS-ON', s.activeShare === null ? '–' : `${Math.round(s.activeShare * 100)}%`, `${L.duration(s.active)} active in LUNA`],
      ], y + 24);
      rule(ctx, y + PAY_H);
    };

    const cols = { name: M + 20, bar: M + W * 0.42, planned: M + W * 0.78, right: M + W };
    const longest = Math.max(...run.stages.map((x) => Math.max(x.plannedMs, x.spentMs)), 1);
    const head = (ctx, y) => {
      text(ctx, 'STAGE', cols.name, y, mono(8), MUTED);
      text(ctx, 'ACTUAL AGAINST PLAN', cols.bar, y, mono(8), MUTED);
      text(ctx, 'TIME', cols.planned, y, mono(8), MUTED, 'right');
      text(ctx, 'RESULT', cols.right, y, mono(8), MUTED, 'right');
    };
    const row = (ctx, st, y) => {
      const bw = cols.planned - 62 - cols.bar, over = st.spentMs > st.plannedMs + L.MIN / 2;
      ctx.lineWidth = 1.4;
      if (st.doneAt) {
        ctx.strokeStyle = GOOD; ctx.beginPath(); ctx.moveTo(M + 1, y); ctx.lineTo(M + 5, y + 4); ctx.lineTo(M + 12, y - 5); ctx.stroke();
      } else {
        ctx.strokeStyle = PLAN; ctx.strokeRect(M + 1.5, y - 4.5, 9, 9);
      }
      text(ctx, st.name, cols.name, y + 4, F(11.5, 500), INK, 'left', cols.bar - cols.name - 10);
      ctx.fillStyle = PLAN; ctx.fillRect(cols.bar, y - 5, Math.max(1, bw * st.plannedMs / longest), 4);
      if (st.spentMs > 0) { ctx.fillStyle = over ? OVER : GOOD; ctx.fillRect(cols.bar, y + 1, Math.max(1, bw * st.spentMs / longest), 5); }
      text(ctx, st.spentMs ? L.duration(st.spentMs) : '–', cols.planned, y, F(11, 500), INK, 'right');
      text(ctx, `of ${L.duration(st.plannedMs)}`, cols.planned, y + 11, F(8.5), MUTED, 'right');
      const result = st.doneAt ? (st.spentMs ? L.difference(st.spentMs - st.plannedMs) : 'not timed') : over ? L.difference(st.spentMs - st.plannedMs) : st.spentMs ? 'in progress' : 'not started';
      text(ctx, result, cols.right, y + 4, F(10), over ? OVERTEXT : MUTED, 'right');
    };

    const notes = [];
    if (pay?.hourly && pay.plannedHourly) {
      const lost = pay.plannedHourly - pay.hourly;
      if (lost >= pay.plannedHourly * 0.03) notes.push(`Going over plan ${pay.finished ? 'took' : 'is taking'} your rate from ${cash(pay.plannedHourly)} to ${cash(pay.hourly)} an hour.`);
      else if (-lost >= pay.plannedHourly * 0.03) notes.push(`Working faster than plan ${pay.finished ? 'lifted' : 'is lifting'} your rate from ${cash(pay.plannedHourly)} to ${cash(pay.hourly)} an hour.`);
      if (pay.usual && pay.againstUsual < -0.5) notes.push(`To earn your usual ${cash(pay.usual)} an hour, this project needed a fee of ${cash(pay.usual * pay.course / L.HOUR)}.`);
    }
    if (s.mostOver) notes.push(`${s.mostOver.name} ran furthest over: ${L.duration(s.mostOver.ms)}. Give it more time in your next template.`);
    if (s.mostUnder) notes.push(`${s.mostUnder.name} finished ${L.duration(-s.mostUnder.ms)} early.`);
    notes.splice(4);
    const activity = [['Playing', L.duration(s.playing)], ['Recording', L.duration(s.recording)], ['Edits', String(s.edits)]];
    const days = s.days.length > 1 ? s.days.slice(-14) : [];
    const closing = (ctx, y) => {
      rule(ctx, y); y += 22;
      text(ctx, 'IN LUNA', M, y, mono(8), MUTED);
      activity.forEach(([k, v], i) => { const x = M + (W / 4) * i; text(ctx, v, x, y + 20, F(14, 500)); text(ctx, k, x, y + 34, F(9), MUTED); });
      y += 60;
      if (notes.length) {
        text(ctx, 'WORTH KNOWING', M, y, mono(8), MUTED); y += 17;
        for (const n of notes) { text(ctx, n, M, y, F(11), INK, 'left', W); y += 16; }
        y += 12;
      }
      if (days.length) {
        text(ctx, s.days.length > 14 ? 'TIME PER DAY, LAST 14' : 'TIME PER DAY', M, y, mono(8), MUTED); y += 16;
        days.forEach(([d, ms], i) => {
          const [yy, mm, dd] = d.split('-').map(Number), x = M + (W / 2) * (i % 2), yy2 = y + Math.floor(i / 2) * 15;
          text(ctx, date(new Date(yy, mm - 1, dd)), x, yy2, F(10)); text(ctx, L.duration(ms), x + W / 2 - 24, yy2, F(10, 500), INK, 'right');
        });
        y += Math.ceil(days.length / 2) * 15 + 10;
      }
      text(ctx, 'Hands-on is time playing, recording or editing in LUNA, plus the two minutes after. Listening breaks and writing away', M, y, F(8.5), MUTED);
      text(ctx, 'from the computer count as time worked, not as hands-on.', M, y + 11, F(8.5), MUTED);
    };
    const closingHeight = 22 + 60 + (notes.length ? 29 + notes.length * 16 : 0) + (days.length ? 26 + Math.ceil(days.length / 2) * 15 : 0) + 20;

    // Paginate: the stages, then the closing block on the same page if it fits.
    const bottom = size.h - 54, pages = [];
    let ops = [header], y = HEAD + PAY_H * (pay ? 2 : 1) + 24;
    const flush = () => { pages.push(ops); ops = []; y = 64; };
    const tableHead = () => { const at = y; ops.push((c) => head(c, at)); y += 24; };
    tableHead();
    for (const st of run.stages) {
      if (y + ROW / 2 > bottom) { flush(); tableHead(); }
      const at = y; ops.push((c) => row(c, st, at)); y += ROW;
    }
    if (y + closingHeight > bottom) flush();
    const at = y; ops.push((c) => closing(c, at));
    flush();

    return pages.map((list, i) => (ctx) => {
      ctx.fillStyle = PAPER; ctx.fillRect(0, 0, size.w, size.h);
      ctx.textBaseline = 'alphabetic';
      for (const op of list) op(ctx);
      text(ctx, `Made with ${L.NAME} by auricle audio`, M, size.h - 30, F(9), MUTED);
      if (pages.length > 1) text(ctx, `${i + 1} / ${pages.length}`, M + W, size.h - 30, F(9), MUTED, 'right');
    });
  }

  /** Draw every page to its own canvas at `scale` pixels per point. */
  async function canvases(run, meta, scale) {
    await Promise.all(['400 12px HostGroteskAuricle', '500 12px HostGroteskAuricle', '12px GeistMono'].map((f) => document.fonts.load(f)));
    const size = pageSize(meta.lang);
    if (!meta.logo) meta.logo = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'brand/logo-white.png'; });
    return layout(run, meta, size).map((draw) => {
      const c = document.createElement('canvas');
      c.width = Math.round(size.w * scale); c.height = Math.round(size.h * scale);
      const ctx = c.getContext('2d');
      ctx.scale(c.width / size.w, c.height / size.h);
      draw(ctx);
      return c;
    });
  }

  /** A PDF of full-page JPEGs: [{ bytes, width, height }], pages `size` points big. */
  function pdf(images, size, title) {
    const enc = new TextEncoder(), parts = [], offsets = [];
    let length = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); length += b.length; };
    const obj = (n, body, stream) => {
      offsets[n] = length;
      push(`${n} 0 obj\n${body}\n`);
      if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
      push('endobj\n');
    };
    // The title is UTF-16 in hex, so any script survives.
    const hex = 'FEFF' + [...Array(title.length)].map((_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
    push('%PDF-1.4\n'); push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const page = (i) => 4 + i * 3;
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${page(i)} 0 R`).join(' ')}] >>`);
    obj(3, `<< /Title <${hex}> /Producer (auricle audio) >>`);
    images.forEach((im, i) => {
      const n = page(i), draw = enc.encode(`q ${size.w} 0 0 ${size.h} 0 0 cm /I Do Q`);
      obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.w} ${size.h}] /Resources << /XObject << /I ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
      obj(n + 1, `<< /Length ${draw.length} >>`, draw);
      obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>`, im.bytes);
    });
    const count = 4 + images.length * 3, xref = length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(length);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  /** The finished PDF as bytes. */
  async function build(run, meta) {
    const images = [];
    for (const c of await canvases(run, meta, 3)) {
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92));
      images.push({ bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
    }
    return pdf(images, pageSize(meta.lang), `${meta.song || 'Session'} - session report`);
  }

  globalThis.TimerReport = { layout, canvases, pdf, build, pageSize };
})();
