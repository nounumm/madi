// 코드 이름 → 기타 운지. 운지는 6번 줄(굵은 줄)부터 1번 줄까지 프렛 번호, null은 치지 않는 줄.
// 자주 쓰는 오픈 코드는 표에서 찾고, 없으면 6번 줄·5번 줄 근음 바레 모양으로 만든다.

const OPEN = {
  'C': 'x32010', 'C7': 'x32310', 'Cmaj7': 'x32000', 'Cadd9': 'x32033', 'Csus4': 'x33011', 'Csus2': 'x30013', 'C6': 'x32210',
  'C/G': '332010', 'C/E': '032010', 'C/B': 'x22010',
  'D': 'xx0232', 'D7': 'xx0212', 'Dm': 'xx0231', 'Dm7': 'xx0211', 'Dmaj7': 'xx0222', 'Dsus4': 'xx0233', 'Dsus2': 'xx0230',
  'D/F#': '200232', 'D/A': 'x00232', 'D/C': 'x30232', 'Dm/C': 'x30231', 'D6': 'xx0202', 'Dadd9': 'xx0230',
  'E': '022100', 'E7': '020100', 'Em': '022000', 'Em7': '022030', 'Esus4': '022200', 'Emaj7': '021100', 'E7sus4': '020200',
  'Em/D': 'xx0000', 'E/G#': '4x2100', 'Em/B': 'x22000',
  'F': '133211', 'Fmaj7': 'xx3210', 'F7': '131211', 'Fm': '133111', 'Fm7': '131111', 'Fsus4': '133311', 'Fadd9': 'xx3213',
  'F/C': 'x33211', 'F/A': 'x03211', 'F/G': '3x3211',
  'G': '320003', 'G7': '320001', 'Gmaj7': '320002', 'Gsus4': '330013', 'G6': '320000', 'Gadd9': '300003', 'Gm': '355333',
  'G/B': 'x20003', 'G/D': 'xx0003', 'G/F#': '2x0003',
  'A': 'x02220', 'A7': 'x02020', 'Am': 'x02210', 'Am7': 'x02010', 'Amaj7': 'x02120', 'Asus4': 'x02230', 'Asus2': 'x02200',
  'A7sus4': 'x02030', 'A6': 'x02222', 'Am6': 'x02212', 'Am/G': '3x2210', 'Am/E': '002210', 'Am/C': 'x32210', 'Am/F#': '2x2210',
  'A/C#': 'x42220', 'A/E': '002220',
  'B': 'x24442', 'B7': 'x21202', 'Bm': 'x24432', 'Bm7': 'x20202', 'Bsus4': 'x24452',
  'Bb': 'x13331', 'F#m': '244222', 'F#m7': '242222', 'F#7': '242322', 'C#m': 'x46654', 'C#m7': 'x46454', 'G#m': '466444'
};

// 근음 프렛 r 기준 상대값. E는 6번 줄 근음, A는 5번 줄 근음
const BARRE = {
  '':     { E: [0, 2, 2, 1, 0, 0], A: [null, 0, 2, 2, 2, 0] },
  m:      { E: [0, 2, 2, 0, 0, 0], A: [null, 0, 2, 2, 1, 0] },
  '7':    { E: [0, 2, 0, 1, 0, 0], A: [null, 0, 2, 0, 2, 0] },
  m7:     { E: [0, 2, 0, 0, 0, 0], A: [null, 0, 2, 0, 1, 0] },
  maj7:   { E: [0, null, 1, 1, 0, null], A: [null, 0, 2, 1, 2, 0] },
  sus4:   { E: [0, 2, 2, 2, 0, 0], A: [null, 0, 2, 2, 3, 0] },
  sus2:   { A: [null, 0, 2, 2, 0, 0] },
  '7sus4': { E: [0, 2, 0, 2, 0, 0], A: [null, 0, 2, 0, 3, 0] },
  '6':    { A: [null, 0, 2, 2, 2, 2] },
  m6:     { A: [null, 0, 2, 2, 1, 2] },
  '9':    { A: [null, 0, -1, 0, 0, null] },
  m7b5:   { E: [0, null, 0, 0, -1, null], A: [null, 0, 1, 0, 1, null] },
  dim7:   { E: [0, null, -1, 0, -1, null], A: [null, 0, 1, -1, 1, null] },
  aug:    { A: [null, 0, -1, -1, -2, null] }
};
const QUALITY_ALIAS = { M7: 'maj7', Maj7: 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', min: 'm', '-': 'm', mi: 'm', 'm7-5': 'm7b5', 'ø': 'm7b5', 'ø7': 'm7b5',
  dim: 'dim7', '°': 'dim7', '°7': 'dim7', '+': 'aug', sus: 'sus4', '7sus': '7sus4', min7: 'm7', '-7': 'm7', add2: 'sus2' };
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// "am7" → { root: 'A', quality: 'm7', bass: null, name: 'Am7' }. 알아볼 수 없으면 null
export function parseChord(text) {
  const m = /^([A-Ga-g])([#b♯♭]?)([^/]*)(?:\/([A-Ga-g])([#b♯♭]?))?$/.exec(String(text).trim());
  if (!m) return null;
  const acc = s => s.replace('♯', '#').replace('♭', 'b');
  const root = m[1].toUpperCase() + acc(m[2]);
  const quality = m[3];
  const bass = m[4] ? m[4].toUpperCase() + acc(m[5]) : null;
  return { root, quality, bass, name: root + quality + (bass ? '/' + bass : '') };
}
const pitch = r => (NOTE[r[0]] + (r[1] === '#' ? 1 : r[1] === 'b' ? -1 : 0) + 12) % 12;
const fromText = t => t.split('').map(c => c === 'x' ? null : +c);

function barre(root, quality) {
  const q = BARRE[quality];
  if (!q) return null;
  const n = pitch(root);
  let best = null;
  for (const [form, base] of [['E', 4], ['A', 9]]) {
    if (!q[form]) continue;
    let r = (n - base + 12) % 12;
    const low = Math.min(...q[form].filter(v => v != null));
    if (r + low < 0) r += 12;
    if (!best || r < best.r) best = { r, frets: q[form].map(v => v == null ? null : r + v) };
  }
  return best && best.frets;
}

// 운지 찾기. approx: 표·바레 모양에 없어서 비슷한 화음(근음의 장·단 3화음)으로 대신 그렸는지
export function chordShape(text) {
  const c = parseChord(text);
  if (!c) return null;
  const sharpToFlat = { 'A#': 'Bb', 'D#': 'Eb', 'G#': 'Ab', 'C#': 'Db', 'F#': 'Gb' };
  for (const key of [c.name, c.root + c.quality]) {
    if (OPEN[key]) return { frets: fromText(OPEN[key]), approx: key !== c.name };
  }
  const flat = sharpToFlat[c.root];
  if (flat && OPEN[flat + c.quality] && !c.bass) return { frets: fromText(OPEN[flat + c.quality]), approx: false };
  const q = QUALITY_ALIAS[c.quality] ?? c.quality;
  if (OPEN[c.root + q]) return { frets: fromText(OPEN[c.root + q]), approx: !!c.bass };
  const exact = barre(c.root, q);
  if (exact) return { frets: exact, approx: !!c.bass };
  const triad = barre(c.root, /^m(?!aj)/.test(q) ? 'm' : '');
  return triad ? { frets: triad, approx: true } : null;
}

// 직접 넣은 운지 "x32010" 또는 "x 10 12 12 12 10". 6줄이 아니면 null
export function parseFrets(text) {
  const t = String(text).trim().toLowerCase();
  if (!t) return null;
  const parts = /\s/.test(t) ? t.split(/\s+/) : t.split('');
  if (parts.length !== 6) return null;
  const out = parts.map(p => p === 'x' ? null : /^\d{1,2}$/.test(p) && +p <= 24 ? +p : NaN);
  return out.some(Number.isNaN) ? null : out;
}
export const fretsText = frets => frets.some(f => f != null && f > 9)
  ? frets.map(f => f == null ? 'x' : f).join(' ')
  : frets.map(f => f == null ? 'x' : f).join('');
