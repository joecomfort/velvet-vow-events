// Makes and reads the QR codes on guest passes, without internet and without any outside library.
// Every pass uses the same small size (version 2, 25 x 25 squares, level Q), so it scans fast and still works when a quarter of it is damaged.
const QR = (() => {
  const N = 25, DATA = 22, ECC = 22, EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x << 1 ^ (x > 127 ? 0x11d : 0); }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0, div = (a, b) => a ? EXP[LOG[a] + 255 - LOG[b]] : 0;
  const MASKS = [(y, x) => (y + x) % 2, y => y % 2, (y, x) => x % 3, (y, x) => (y + x) % 3, (y, x) => ((y >> 1) + Math.floor(x / 3)) % 2, (y, x) => y * x % 2 + y * x % 3, (y, x) => (y * x % 2 + y * x % 3) % 2, (y, x) => ((y + x) % 2 + y * x % 3) % 2];
  const formatBits = mask => { const d = 3 << 3 | mask; let r = d; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537; return (d << 10 | r) ^ 0x5412; }; // 3 means level Q
  // Where the 15 format bits sit, twice
  const FORMAT = [[], []];
  for (let i = 0; i < 15; i++) { FORMAT[0].push(i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i]); FORMAT[1].push(i < 8 ? [8, N - 1 - i] : [N - 15 + i, 8]); }
  // The squares that never change: 1 dark, 0 light, undefined for data
  const base = Array.from({ length: N }, () => Array(N)), put = (y, x, v) => { if (y >= 0 && x >= 0 && y < N && x < N) base[y][x] = v; };
  for (const [cy, cx] of [[3, 3], [3, N - 4], [N - 4, 3]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const d = Math.max(Math.abs(y), Math.abs(x)); put(cy + y, cx + x, d !== 2 && d !== 4 ? 1 : 0); }
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(18 + y, 18 + x, Math.max(Math.abs(y), Math.abs(x)) !== 1 ? 1 : 0);
  for (let i = 8; i < N - 8; i++) { put(6, i, i % 2 ? 0 : 1); put(i, 6, i % 2 ? 0 : 1); }
  put(N - 8, 8, 1);
  const isFormat = Array.from({ length: N }, () => Array(N).fill(false)); FORMAT.flat().forEach(([y, x]) => { isFormat[y][x] = true; });
  const ORDER = [];
  for (let right = N - 1, up = true; right > 0; right -= 2, up = !up) { if (right === 6) right--; for (let i = 0; i < N; i++) for (const x of [right, right - 1]) { const y = up ? N - 1 - i : i; if (base[y][x] === undefined && !isFormat[y][x]) ORDER.push([y, x]); } }
  const GEN = [1]; for (let i = 0; i < ECC; i++) { GEN.push(0); for (let j = GEN.length - 1; j > 0; j--) GEN[j] ^= mul(GEN[j - 1], EXP[i]); }

  /** The squares for a short text, up to 20 letters. */
  function make(text) {
    const bytes = [...new TextEncoder().encode(text)]; if (bytes.length > 20) throw new Error('Too long for a pass.');
    let bits = '0100' + bytes.length.toString(2).padStart(8, '0') + bytes.map(b => b.toString(2).padStart(8, '0')).join('') + '0000'; bits = bits.slice(0, DATA * 8); while (bits.length % 8) bits += '0';
    const words = bits.match(/.{8}/g).map(b => parseInt(b, 2)); for (let i = 0; words.length < DATA; i++) words.push(i % 2 ? 0x11 : 0xEC);
    const rest = [...words, ...Array(ECC).fill(0)]; for (let i = 0; i < DATA; i++) { const k = rest[i]; if (k) GEN.forEach((g, j) => { rest[i + j] ^= mul(g, k); }); }
    const all = [...words, ...rest.slice(DATA)], tries = MASKS.map((hide, m) => {
      const q = base.map(r => r.slice()), f = formatBits(m);
      ORDER.forEach(([y, x], i) => { q[y][x] = (i < 352 ? all[i >> 3] >> 7 - i % 8 & 1 : 0) ^ (hide(y, x) ? 0 : 1); });
      FORMAT.forEach(copy => copy.forEach(([y, x], i) => { q[y][x] = f >> i & 1; }));
      let bad = 0, dark = 0; // Long runs, solid blocks and too much of one colour are harder to scan
      for (let y = 0; y < N; y++) for (let x = 0, a = 0, b = 0; x < N; x++) { dark += q[y][x]; a = x && q[y][x] === q[y][x - 1] ? a + 1 : 1; b = x && q[x][y] === q[x - 1][y] ? b + 1 : 1; bad += (a === 5 ? 3 : a > 5 ? 1 : 0) + (b === 5 ? 3 : b > 5 ? 1 : 0); if (y && x && q[y][x] === q[y - 1][x] && q[y][x] === q[y][x - 1] && q[y][x] === q[y - 1][x - 1]) bad += 3; }
      return { q, bad: bad + Math.floor(Math.abs(dark / (N * N) - .5) * 20) * 10 };
    });
    return tries.sort((a, b) => a.bad - b.bad)[0].q;
  }
  /** The code as a picture that stays sharp at any size, with the white edge scanners need. */
  const svg = text => { let d = ''; make(text).forEach((r, y) => r.forEach((v, x) => { if (v) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'; })); return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h33v33H0z"/><path fill="#000" d="' + d + '"/></svg>'; };

  /** Repairs up to 11 wrong bytes. Gives null when there are more. */
  function repair(w) {
    const syn = Array.from({ length: ECC }, (_, i) => w.reduce((s, b) => mul(s, EXP[i]) ^ b, 0)); if (!syn.some(Boolean)) return w;
    let loc = [1], old = [1], gap = 1, last = 1, size = 0;
    for (let n = 0; n < ECC; n++) {
      let d = syn[n]; for (let i = 1; i <= size; i++) d ^= mul(loc[i] || 0, syn[n - i]);
      if (!d) { gap++; continue; }
      const keep = loc.slice(), k = div(d, last); old.forEach((v, i) => { loc[i + gap] = (loc[i + gap] || 0) ^ mul(k, v); }); for (let i = 0; i < loc.length; i++) loc[i] = loc[i] || 0;
      if (2 * size <= n) { size = n + 1 - size; old = keep; last = d; gap = 1; } else gap++;
    }
    if (size > ECC / 2) return null;
    const omega = Array.from({ length: ECC }, (_, i) => { let v = 0; for (let j = 0; j <= i; j++) v ^= mul(syn[j], loc[i - j] || 0); return v; }), out = w.slice(); let fixed = 0;
    for (let p = 0; p < w.length; p++) { // p counts from the last byte
      const inv = EXP[(255 - p) % 255], at = poly => poly.reduceRight((s, c) => mul(s, inv) ^ c, 0); if (at(loc)) continue;
      const slope = loc.reduce((s, c, i) => i % 2 ? s ^ mul(c, EXP[(255 - p) * (i - 1) % 255]) : s, 0); if (!slope) return null;
      out[w.length - 1 - p] ^= mul(EXP[p], div(at(omega), slope)); fixed++;
    }
    return fixed === size ? out : null;
  }
  function readSquares(at) {
    let best = [99, 0]; for (let m = 0; m < 8; m++) { const f = formatBits(m); for (const copy of FORMAT) { const wrong = copy.reduce((s, [y, x], i) => s + (at(y, x) !== (f >> i & 1)), 0); if (wrong < best[0]) best = [wrong, m]; } }
    if (best[0] > 4) return null;
    const w = Array(DATA + ECC).fill(0), hide = MASKS[best[1]]; for (let i = 0; i < 352; i++) { const [y, x] = ORDER[i]; w[i >> 3] = w[i >> 3] << 1 | at(y, x) ^ (hide(y, x) ? 0 : 1); }
    const good = repair(w); if (!good || good[0] >> 4 !== 4) return null;
    const bit = i => good[i >> 3] >> 7 - i % 8 & 1, byte = i => { let v = 0; for (let k = 0; k < 8; k++) v = v << 1 | bit(i + k); return v; }, len = byte(4);
    return len && len <= 20 ? new TextDecoder().decode(new Uint8Array(Array.from({ length: len }, (_, i) => byte(12 + i * 8)))) : null;
  }

  /** Black or white for each dot, compared with the light around it, so shadows and dim halls are fine. */
  function blackWhite(px, w, h, smooth) {
    const g = new Uint8Array(w * h), soft = new Uint8Array(w * h), sums = new Float64Array((w + 1) * (h + 1)), out = new Uint8Array(w * h), r = Math.max(8, Math.round(Math.min(w, h) / 12));
    for (let y = 0; y < h; y++) for (let x = 0, line = 0; x < w; x++) { const i = y * w + x, v = g[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 151 + px[i * 4 + 2] * 28) >> 8; line += v; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + line; }
    soft.set(g); if (smooth) for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; soft[i] = (4 * g[i] + 2 * (g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) + g[i - w - 1] + g[i - w + 1] + g[i + w - 1] + g[i + w + 1]) >> 4; }
    for (let y = 0; y < h; y++) { const a = Math.max(0, y - r), b = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const c = Math.max(0, x - r), d = Math.min(w, x + r + 1), mean = (sums[b * (w + 1) + d] - sums[a * (w + 1) + d] - sums[b * (w + 1) + c] + sums[a * (w + 1) + c]) / ((b - a) * (d - c)); out[y * w + x] = soft[y * w + x] < mean - (smooth ? 2 : 4) ? 1 : 0; } }
    return out;
  }
  /** Checks for dark 1, light 1, dark 3, light 1, dark 1 through a point. Gives the middle and the total width. */
  function cross(b, w, h, x, y, dx, dy) {
    const at = k => { const X = Math.round(x + dx * k), Y = Math.round(y + dy * k); return X < 0 || Y < 0 || X >= w || Y >= h ? -1 : b[Y * w + X]; }, side = s => { const n = [0, 0, 0]; let k = 0; for (let part = 0; part < 3; part++) { const want = part === 1 ? 0 : 1; while (at(k) === want && n[part] < w) { n[part]++; k += s; } if (!n[part]) return null; } return n; };
    if (at(0) !== 1) return null;
    const f = side(1), e = side(-1); if (!f || !e) return null;
    const total = f[0] + f[1] + f[2] + e[0] + e[1] + e[2] - 1, m = total / 7, close = (v, k) => Math.abs(v - k * m) < m * (k === 3 ? 1.2 : .75) + .6;
    return total >= 7 && close(f[1], 1) && close(f[2], 1) && close(e[1], 1) && close(e[2], 1) && close(f[0] + e[0] - 1, 3) ? { shift: (f[0] - e[0]) / 2, total } : null;
  }
  function corners(b, w, h) {
    const found = [];
    for (let y = 1; y < h; y += 2) for (let x = 0, n = [0, 0, 0, 0, 0], now = 0; x <= w; x++) {
      const v = x < w ? b[y * w + x] : 1 - now; if (v === now) { n[4]++; continue; }
      if (now === 1) { const t = n[0] + n[1] + n[2] + n[3] + n[4], m = t / 7;
        if (t >= 7 && n[0] && Math.abs(n[2] - 3 * m) < 1.2 * m + .6 && [0, 1, 3, 4].every(i => Math.abs(n[i] - m) < .75 * m + .6)) {
          let cx = x - n[4] - n[3] - n[2] / 2 - .5, cy = y; const up = cross(b, w, h, cx, cy, 0, 1);
          if (up) { cy += up.shift; const flat = cross(b, w, h, cx, cy, 1, 0); if (flat && Math.max(up.total, flat.total) < 1.8 * Math.min(up.total, flat.total)) { cx += flat.shift; const size = (up.total + flat.total) / 14, same = found.find(p => Math.hypot(p.x - cx, p.y - cy) < size * 2.5);
            if (same) { same.x = (same.x * same.n + cx) / (same.n + 1); same.y = (same.y * same.n + cy) / (same.n + 1); same.size = (same.size * same.n + size) / (same.n + 1); same.n++; } else found.push({ x: cx, y: cy, size, n: 1 }); } }
        } }
      n = [n[1], n[2], n[3], n[4], 1]; now = v;
    }
    return found.sort((p, q) => q.n - p.n).slice(0, 9);
  }
  /** Turns a place on the code into a place in the picture, from four known points. */
  function warp(from, to) {
    const m = []; from.forEach(([x, y], i) => { const [u, v] = to[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
    for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r; if (Math.abs(m[p][c]) < 1e-9) return null; [m[c], m[p]] = [m[p], m[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]; } }
    const s = m.map((r, i) => r[8] / r[i]); return (x, y) => { const d = s[6] * x + s[7] * y + 1; return [(s[0] * x + s[1] * y + s[2]) / d, (s[3] * x + s[4] * y + s[5]) / d]; };
  }
  /** Finds a pass in a picture. image is {data, width, height} as a canvas gives it. Returns the text or null. smooth helps with grainy pictures. */
  function read(image, smooth) {
    const w = image.width, h = image.height, b = blackWhite(image.data, w, h, smooth), dots = corners(b, w, h), dark = (x, y) => { x = Math.round(x); y = Math.round(y); return x < 0 || y < 0 || x >= w || y >= h ? 0 : b[y * w + x]; }, sets = [];
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) for (let k = j + 1; k < dots.length; k++) {
      const t = [dots[i], dots[j], dots[k]], sizes = t.map(p => p.size); if (Math.max(...sizes) > 2.2 * Math.min(...sizes)) continue;
      const far = [[0, 1, 2], [0, 2, 1], [1, 2, 0]].map(([a, c, o]) => ({ a: t[a], c: t[c], o: t[o], d: Math.hypot(t[a].x - t[c].x, t[a].y - t[c].y) })).sort((p, q) => q.d - p.d)[0], o = far.o; let { a, c } = far;
      const la = Math.hypot(a.x - o.x, a.y - o.y), lc = Math.hypot(c.x - o.x, c.y - o.y), cos = ((a.x - o.x) * (c.x - o.x) + (a.y - o.y) * (c.y - o.y)) / (la * lc), step = (la + lc) / 36, size = (sizes[0] + sizes[1] + sizes[2]) / 3;
      if (Math.abs(cos) > .6 || Math.max(la, lc) > 2.2 * Math.min(la, lc) || step < size * .55 || step > size * 1.7) continue;
      if ((a.x - o.x) * (c.y - o.y) - (a.y - o.y) * (c.x - o.x) < 0) [a, c] = [c, a];
      sets.push({ o, a, c, bad: Math.abs(cos) + Math.abs(la - lc) / (la + lc) + Math.abs(step / size - 1) });
    }
    for (const { o, a, c } of sets.sort((p, q) => p.bad - q.bad).slice(0, 12)) {
      const ax = [(a.x - o.x) / 18, (a.y - o.y) / 18], cx = [(c.x - o.x) / 18, (c.y - o.y) / 18], spot = (u, v) => [o.x + ax[0] * u + cx[0] * v, o.y + ax[1] * u + cx[1] * v], known = [[3.5, 3.5], [21.5, 3.5], [3.5, 21.5], [18.5, 18.5]], tries = [];
      for (let u = -5; u <= 5; u += .34) for (let v = -5; v <= 5; v += .34) { let s = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) { const p = spot(15 + u + x, 15 + v + y), want = Math.max(Math.abs(x), Math.abs(y)) === 1 ? 0 : 1; s += dark(p[0], p[1]) === want ? 1 : 0; } if (s >= 19) tries.push({ s: s - Math.hypot(u, v) * .35, u, v }); }
      tries.sort((p, q) => q.s - p.s); const use = []; for (const t of tries) { if (use.length === 7) break; if (!use.some(q => Math.hypot(q.u - t.u, q.v - t.v) < .5)) use.push(t); } use.push({ u: 0, v: 0 });
      for (const t of use) { const map = warp(known, [[o.x, o.y], [a.x, a.y], [c.x, c.y], spot(15 + t.u, 15 + t.v)]); if (!map) continue;
        const at = (y, x) => { let s = 0; for (const [i, j] of [[.5, .5], [.3, .5], [.7, .5], [.5, .3], [.5, .7]]) { const p = map(x + i, y + j); s += dark(p[0], p[1]); } return s > 2 ? 1 : 0; }, text = readSquares(at); if (text) return text; }
    }
    return null;
  }
  return { make, svg, read, repair };
})();
if (typeof module !== 'undefined') module.exports = QR;
