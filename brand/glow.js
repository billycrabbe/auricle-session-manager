// The auricle mesh gradient: orange, magenta and violet light over near-black, with film grain.
// Used by the report header and the page.
(() => {
  let grain = null;
  function noise() {
    if (grain) return grain;
    grain = document.createElement('canvas');
    grain.width = grain.height = 256;
    const g = grain.getContext('2d'), d = g.createImageData(256, 256);
    let seed = 7; // fixed, so the preview and the PDF match
    for (let i = 0; i < d.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = seed % 256; d.data[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    return grain;
  }
  /** Fill x, y, w, h. `spots` are [colour, centre x, centre y, radius], as parts of w, h and the longer side. */
  function paint(ctx, x, y, w, h, spots, grainAlpha = 0.1) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = '#0b0c0e'; ctx.fillRect(x, y, w, h);
    const long = Math.max(w, h);
    for (const [rgb, cx, cy, r, a = 1] of spots) {
      const g = ctx.createRadialGradient(x + cx * w, y + cy * h, 0, x + cx * w, y + cy * h, r * long);
      for (let k = 0; k <= 8; k++) g.addColorStop(k / 8, `rgba(${rgb},${a * (0.5 + 0.5 * Math.cos((Math.PI * k) / 8))})`);
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    }
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = grainAlpha * 2;
    ctx.fillStyle = ctx.createPattern(noise(), 'repeat'); ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
  const ORANGE = '255,122,69', MAGENTA = '196,108,240', VIOLET = '122,92,240';
  globalThis.AuricleGlow = { paint, noise, ORANGE, MAGENTA, VIOLET };
})();
