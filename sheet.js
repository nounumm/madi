// 악보 만들기의 자료(source) → alphaTex(alphaTab 악보 글자 형식), 연주 순서.
// 화면·브라우저 없이 돌아서 node로 시험할 수 있다.
import { chordShape, parseChord, parseFrets } from './chords.js';

// source 예:
// { v: 1, title, subtitle, artist, arranger, bpm: 90, time: '4/4', capo: 0, grid: 8, notation: false,
//   patterns: [{ id: 'A', kind: 'strum', steps: 'D-DU-UDU', pm: false }],
//     스트로크 칸: D 다운, U 업, X 뮤트 / 핑거 칸: B 베이스, T 윗줄, P 같이, S 슬랩+윗줄 / - 앞 소리 이어서
//   sections: [{ id: 's1', name: '인트로', pattern: 'A', repeat: 2, ending: 1, bars: ['C', 'G', 'Am F', ''],
//                lyricsOn: true, lyrics: [{ bars: ['불빛', …] }, { bars: [...] }] }],  // 가사 줄 = 반복 차례
//     빈 마디는 앞 코드 그대로. ending k: 마지막 2k마디가 1번 괄호(k)·2번 괄호(k)
//   jump: { kind: 'none'|'DC'|'DS', segno, from, end: 'none'|'fine'|'coda', fine, toCoda, coda },  // 파트 id
//   shapes: { C: 'x32010' } }                                     // 직접 고친 운지만
// Firestore에 그대로 올라가서 배열 안에 배열을 두지 않는다.

export const TIMES = ['4/4', '3/4', '2/4', '6/8'];
export const KINDS = { strum: 'DUX', finger: 'BTPS' };

export function timeInfo(time, grid) {
  const [num, den] = time.split('/').map(Number);
  const slots = num * grid / den;
  // 6/8은 점4분음표 한 박에 8분 3칸
  const perBeat = den === 8 && num % 3 === 0 ? 3 * grid / 8 : grid / den;
  return { num, den, slots, perBeat, beats: slots / perBeat };
}

export const newId = () => 's' + Math.random().toString(36).slice(2, 9);
export const newSection = (name, pattern) => ({ id: newId(), name, pattern, repeat: 1, ending: 0, bars: ['', '', '', ''], lyricsOn: false, lyrics: [] });

export function newSource() {
  return normalize({
    v: 1, title: '', bpm: 90, time: '4/4', capo: 0, grid: 8,
    patterns: [{ id: 'A', kind: 'strum', steps: 'D-DU-UDU', pm: false }],
    sections: [newSection('인트로', 'A')],
    shapes: {}
  });
}

// 예전에 만든 악보도 새 항목을 채워서 연다
export function normalize(src) {
  const s = { subtitle: '', artist: '', arranger: '', notation: false, shapes: {}, ...src };
  s.patterns = s.patterns.map(p => ({ kind: 'strum', pm: false, ...p }));
  s.sections = s.sections.map(x => ({ ending: 0, lyricsOn: false, lyrics: [], ...x, id: x.id || newId() }));
  s.jump = { kind: 'none', segno: '', from: '', end: 'none', fine: '', toCoda: '', coda: '', ...(s.jump || {}) };
  return s;
}

// 칸 수가 바뀌면(박자·8분/16분) 패턴을 새 칸 수에 맞춘다
export function resizeSteps(steps, oldGrid, newGrid, slots) {
  let s = steps;
  if (newGrid > oldGrid) s = [...s].map(c => c + '-').join('');
  else if (newGrid < oldGrid) s = [...s].filter((_, i) => i % 2 === 0).map((c, k) => c !== '-' ? c : steps[k * 2 + 1] || '-').join('');
  return Array.from({ length: slots }, (_, i) => s[i % s.length] || '-').join('');
}

// 자주 쓰는 패턴 (종류·칸 수별)
const PRESET_STEPS = {
  strum: {
    4: ['D-DU', 'DUDU', 'D-D-'],
    6: ['D-DUDU', 'D-D-D-', 'DUDUDU', 'D--D--', 'D-UD-U'],
    8: ['D-DU-UDU', 'DUDUDUDU', 'D-D-D-D-', 'D-DUD-DU', 'D-XUD-XU'],
    12: ['D-DUDUD-DUDU', 'DUDUDUDUDUDU'],
    16: ['D-DUD-DUD-DUD-DU', 'DUDUDUDUDUDUDUDU', 'D---D-DU-UDUD-DU']
  },
  finger: {
    4: ['B-T-', 'P-S-'],
    6: ['B-T-T-', 'P-S-S-', 'B-TTTT'],
    8: ['B-T-B-T-', 'P-S-P-S-', 'P-STP-ST', 'BTTTBTTT'],
    12: ['B-T-T-B-T-T-', 'P-S-S-P-S-S-'],
    16: ['B---T---B---T---', 'P---S-T-P---S-T-', 'P-T-S-T-P-T-S-T-']
  }
};
export const presets = (kind, slots) => (PRESET_STEPS[kind] || PRESET_STEPS.strum)[slots] || [];
export const defaultSteps = (kind, slots) => presets(kind, slots)[0] || (kind === 'finger' ? 'B' : 'D') + '-'.repeat(slots - 1);

const NO_CHORD = /^(n\.?c\.?|-)$/i;
export const splitBar = bar => String(bar || '').trim().split(/\s+/).filter(Boolean);

// 쓰인 코드 목록 (나온 순서). 운지 화면용
export function usedChords(src) {
  const out = new Map();
  for (const sec of src.sections) for (const bar of sec.bars) for (const t of splitBar(bar)) {
    if (t === '%' || NO_CHORD.test(t)) continue;
    const c = parseChord(t);
    const name = c ? c.name : t;
    if (out.has(name)) continue;
    const auto = c ? chordShape(name) : null;
    const own = src.shapes && src.shapes[name] ? parseFrets(src.shapes[name]) : null;
    out.set(name, { name, valid: !!c, auto, own, custom: !!(src.shapes && src.shapes[name]) });
  }
  return [...out.values()];
}

// ---------- 곡 구조: 파트·괄호·되돌아가기 ----------

// 파트마다 마디 번호와 괄호, 되돌아가기 위치를 정리한다. 맞지 않는 설정은 빼고 경고를 남긴다.
// buildTex(그리기)와 playSeq(연주 순서)가 같이 써서 둘이 어긋나지 않는다
export function resolve(src) {
  const warnings = [];
  const secs = [];
  let at = 1;
  for (const sec of src.sections) {
    const n = sec.bars.length;
    if (!n) continue;
    const rep = Math.max(1, sec.repeat | 0);
    let k = rep > 1 ? Math.max(0, sec.ending | 0) : 0;
    if (k && n < 2 * k + 1) { warnings.push(`「${sec.name || '이름 없는 파트'}」는 마디가 모자라 1·2번 괄호를 빼고 그렸습니다`); k = 0; }
    secs.push({ sec, id: sec.id, start: at, n, rep, k, body: n - 2 * k });
    at += n;
  }
  const idx = id => secs.findIndex(r => r.id === id);
  const j = src.jump || {};
  let jump = null;
  if (j.kind === 'DC' || j.kind === 'DS') {
    const from = idx(j.from), segno = j.kind === 'DS' ? idx(j.segno) : 0;
    const end = j.end || 'none';
    const fine = idx(j.fine), toCoda = idx(j.toCoda), coda = idx(j.coda);
    const bad = from < 0 ? '되돌아갈 파트를 고르지 않았습니다'
      : segno < 0 ? '세뇨 파트를 고르지 않았습니다'
      : segno > from ? '세뇨가 D.S. 파트보다 뒤에 있습니다'
      : end === 'fine' && fine < segno ? 'Fine 파트가 되돌아간 곳보다 앞에 있습니다'
      : end === 'coda' && (toCoda < segno || toCoda > from) ? 'To Coda 파트는 되돌아간 곳과 D.S. 파트 사이여야 합니다'
      : end === 'coda' && coda <= from ? 'Coda 파트는 D.S. 파트보다 뒤여야 합니다'
      : '';
    if (bad) warnings.push(`되돌아가기를 빼고 그렸습니다: ${bad}`);
    else jump = { kind: j.kind, from, segno, end, fine, toCoda, coda };
  }
  return { secs, jump, warnings };
}

// 한 파트를 한 번 지날 때 마디 번호. pass: 몇 번째 반복인지 (1부터)
function passBars(r, pass) {
  const out = [];
  for (let i = 0; i < r.body; i++) out.push(r.start + i);
  if (r.k) { const e = pass < r.rep ? r.start + r.body : r.start + r.body + r.k; for (let i = 0; i < r.k; i++) out.push(e + i); }
  return out;
}
// replay: D.S.·D.C. 뒤에는 반복 없이 마지막 괄호로 (analyze.js와 같은 규칙)
const sectionSeq = (r, replay) => replay ? passBars(r, r.rep) : Array.from({ length: r.rep }, (_, p) => passBars(r, p + 1)).flat();

// 연주 순서: 파트를 위에서부터 반복 횟수만큼, 되돌아가기가 있으면 따른다
export function playSeq(src) {
  const { secs, jump } = resolve(src);
  const seq = [];
  if (!jump) { for (const r of secs) seq.push(...sectionSeq(r, false)); return seq; }
  for (let i = 0; i <= jump.from; i++) seq.push(...sectionSeq(secs[i], false));
  for (let i = jump.segno; i < secs.length; i++) {
    seq.push(...sectionSeq(secs[i], true));
    if (jump.end === 'fine' && i === jump.fine) break;
    if (jump.end === 'coda' && i === jump.toCoda) { for (let c = jump.coda; c < secs.length; c++) seq.push(...sectionSeq(secs[c], false)); break; }
  }
  return seq;
}

// ---------- alphaTex ----------

// 길이(칸)를 음표로 나눈다. [칸 수, 음표 값(1·2·4·8·16), 점음표?] 목록
function pieces(len, grid) {
  const vals = [];
  for (const d of [1, 2, 4, 8, 16]) {
    if (d > grid) continue;
    const s = grid / d;
    if (Number.isInteger(s * 1.5) && d * 2 <= grid) vals.push([s * 1.5, d, true]);
    vals.push([s, d, false]);
  }
  vals.sort((a, b) => b[0] - a[0]);
  const out = [];
  let left = len;
  while (left > 0) {
    const v = vals.find(x => x[0] <= left);
    out.push(v); left -= v[0];
  }
  return out;
}

const q = s => '"' + String(s).replace(/["\\]/g, '') + '"';

// 칸 하나에서 칠 줄. [프렛 또는 'x', 줄 번호(1=가는 줄)] 목록
function struck(s, frets) {
  const played = frets.map((f, j) => f == null ? null : [f, 6 - j]).filter(Boolean);
  if (!played.length) return [];
  if (s === 'D' || s === 'U') return played;
  if (s === 'X') return played.map(([, str]) => ['x', str]);
  const bass = played[0];
  const upper = played.length > 3 ? played.slice(-3) : played;
  const uniq = list => [...new Map(list.map(n => [n[1], n])).values()].sort((a, b) => a[1] - b[1]);
  if (s === 'B') return [bass];
  if (s === 'T') return upper;
  if (s === 'P') return uniq([bass, ...upper]);
  if (s === 'S') return uniq([...upper, ...[5, 6].filter(str => !upper.some(n => n[1] === str)).map(str => ['x', str])]);
  return [];
}

// 가사 낱말을 마디 안 소리 나는 박에 고르게 나눈다 (한 박에 몰면 옆 마디와 겹친다).
// 절이 여럿이면 모두 같은 박에 놓는다. alphaTab은 빈 가사 줄 높이를 0으로 재서,
// 1절이 빈 박에 2절만 있으면 2절이 1절 줄로 올라간다. 그래서 낱말이 적은 절에 맞춰 묶는다
function spreadLines(texts, count) {
  const lines = texts.map(t => String(t || '').trim().split(/\s+/).filter(Boolean));
  const counts = lines.filter(w => w.length).map(w => w.length);
  if (!counts.length || !count) return lines.map(() => []);
  const slots = Math.min(count, ...counts);
  const at = Array.from({ length: slots }, (_, i) => Math.floor(i * count / slots));
  return lines.map(words => {
    const out = Array(count).fill('');
    if (words.length) at.forEach((e, i) => { out[e] = words.slice(Math.floor(i * words.length / slots), Math.floor((i + 1) * words.length / slots)).join(' '); });
    return out;
  });
}

const JUMP_FROM = { DC: { none: 'dacapo', fine: 'dacapoalfine', coda: 'dacapoalcoda' }, DS: { none: 'dalsegno', fine: 'dalsegnoalfine', coda: 'dalsegnoalcoda' } };

// alphaTex와 함께 마디별 정보(파트 번호)와 경고를 돌려준다
export function buildTex(src) {
  const { num, den, slots, perBeat, beats } = timeInfo(src.time, src.grid);
  const { secs, jump, warnings } = resolve(src);
  const shapes = new Map();
  const shapeOf = name => {
    if (shapes.has(name)) return shapes.get(name);
    let frets = null;
    if (src.shapes && src.shapes[name]) {
      frets = parseFrets(src.shapes[name]);
      if (!frets) warnings.push(`${name} 운지 「${src.shapes[name]}」를 읽지 못해 기본 운지로 그렸습니다`);
    }
    if (!frets) {
      const auto = chordShape(name);
      if (auto) { frets = auto.frets; if (auto.approx) warnings.push(`${name}는 비슷한 운지로 그렸습니다. 운지를 직접 넣을 수 있습니다`); }
    }
    shapes.set(name, frets);
    return frets;
  };

  const lines = [];
  const bars = [];
  let prev = null;  // 빈 마디·%는 앞 코드를 잇는다
  let shown = null;  // 코드 이름은 바뀔 때와 파트 첫 마디에만 쓴다
  secs.forEach((r, ri) => {
    const sec = r.sec;
    const pat = src.patterns.find(p => p.id === sec.pattern) || src.patterns[0];
    const finger = pat.kind === 'finger';
    const lyricLines = sec.lyricsOn ? Math.min(r.rep, sec.lyrics.length) : 0;
    for (let L = 0; L < lyricLines; L++) {
      const extra = sec.lyrics[L].bars.slice(r.n).filter(t => String(t).trim()).length;
      if (extra) warnings.push(`「${sec.name || '이름 없는 파트'}」 ${r.rep > 1 ? `${L + 1}절 ` : ''}가사가 마디보다 ${extra}줄 많아 넘친 줄은 빼고 그렸습니다`);
    }
    sec.bars.forEach((bar, bi) => {
      const meta = [];
      if (!bars.length) meta.push(`\\ts ${num} ${den}`);
      if (bi === 0 && sec.name) meta.push(`\\section ${q(sec.name)}`);
      if (bi === 0 && r.rep > 1) meta.push('\\ro');
      if (r.k && bi >= r.body) meta.push(bi < r.body + r.k ? `\\ae (${Array.from({ length: r.rep - 1 }, (_, i) => i + 1).join(' ')})` : `\\ae ${r.rep}`);
      if (r.rep > 1 && bi === (r.k ? r.body + r.k - 1 : r.n - 1)) meta.push(`\\rc ${r.rep}`);
      if (jump) {
        if (bi === 0 && jump.kind === 'DS' && ri === jump.segno) meta.push('\\jump segno');
        if (bi === 0 && jump.end === 'coda' && ri === jump.coda) meta.push('\\jump coda');
        if (bi === r.n - 1 && jump.end === 'fine' && ri === jump.fine) meta.push('\\jump fine');
        if (bi === r.n - 1 && jump.end === 'coda' && ri === jump.toCoda) meta.push('\\jump dacoda');
        if (bi === r.n - 1 && ri === jump.from) meta.push(`\\jump ${JUMP_FROM[jump.kind][jump.end]}`);
      }

      // 마디 안 코드와 시작 칸. 코드 수가 박 수 이하면 박에 맞춰 나눈다
      let toks = splitBar(bar).map(t => t === '%' ? prev : t);
      if (!toks.length && prev) toks = [prev];
      const chords = toks.map((t, k) => {
        const start = toks.length <= beats ? Math.floor(k * beats / toks.length) * perBeat : Math.floor(k * slots / toks.length);
        if (!t || NO_CHORD.test(t)) return { start, name: null };
        const c = parseChord(t);
        if (!c) { warnings.push(`「${t}」는 코드 이름으로 읽지 못해 쉼표로 그렸습니다`); return { start, name: null }; }
        const frets = shapeOf(c.name);
        if (!frets) warnings.push(`${c.name} 운지를 몰라 쉼표로 그렸습니다. 운지를 직접 넣어 주세요`);
        return { start, name: c.name, frets };
      });
      if (toks.length) prev = toks.at(-1);

      // 소리 나는 칸: 패턴에 칸이 있거나, 마디 중간에 코드가 바뀌는 칸
      const events = [];
      for (let i = 0; i < slots; i++) {
        const ch = [...chords].reverse().find(c => c.start <= i);
        const changes = chords.some((c, k) => k > 0 && c.start === i);
        let s = pat.steps[i] || '-';
        if (s === '-' && changes) s = finger ? 'P' : i % perBeat === 0 ? 'D' : 'U';
        if (!(ch && ch.frets)) s = '-';  // 코드가 없는 칸은 쉼표 하나로 합친다
        if (s !== '-' || i === 0 || changes) events.push({ i, s, ch: ch && ch.frets ? ch : null, notes: ch && ch.frets ? struck(s, ch.frets) : [] });
      }
      const sounding = events.filter(e => e.notes.length);
      const words = spreadLines(Array.from({ length: lyricLines }, (_, L) => sec.lyrics[L] && sec.lyrics[L].bars[bi]), sounding.length);

      const pm = pat.pm ? '{pm}' : '';
      let forceName = bi === 0;
      const out = [];
      events.forEach((e, k) => {
        const len = (k + 1 < events.length ? events[k + 1].i : slots) - e.i;
        const ring = e.notes.filter(n => n[0] !== 'x');  // 이어서 울리는 줄 (뮤트 음은 잇지 않는다)
        pieces(len, src.grid).forEach(([, d, dot], p) => {
          const dur = `.${d}`, dt = dot ? ' {d}' : '';
          if (!e.notes.length || (p > 0 && !ring.length)) { out.push(`r${dur}${dt}`); return; }
          if (p > 0) { out.push(`(${ring.map(([, str]) => `-.${str}`).join(' ')})${dur}${dt}`); return; }
          const fx = [];
          if (e.ch.name !== shown || forceName) { fx.push(`ch ${q(e.ch.name)}`); shown = e.ch.name; forceName = false; }
          if (!finger) fx.push(e.s === 'U' ? 'su' : 'sd');  // 다운 ⊓, 업 V 피킹 기호
          const si = sounding.indexOf(e);
          words.forEach((w, L) => { if (w[si]) fx.push(`lyrics ${L} ${q(w[si])}`); });
          if (dot) fx.push('d');
          out.push(`(${e.notes.map(([f, str]) => `${f}.${str}${pm}`).join(' ')})${dur}${fx.length ? ` {${fx.join(' ')}}` : ''}`);
        });
      });
      lines.push(`${meta.join(' ')} ${out.join(' ')} |`.trim());
      bars.push({ section: ri });
    });
  });

  const head = [`\\title ${q(src.title || '제목 없음')}`];
  if (src.subtitle) head.push(`\\subtitle ${q(src.subtitle)}`);
  if (src.artist) head.push(`\\artist ${q(src.artist)}`);
  if (src.arranger) head.push(`\\music (${q(src.arranger)} "편곡 %MUSIC%" right)`);
  head.push(`\\tempo ${src.bpm}`, '.', '\\track "Guitar"', `\\staff {${src.notation ? 'score tabs' : 'tabs'}}`);
  if (src.capo > 0) head.push(`\\capo ${src.capo}`);
  for (const [name, frets] of shapes) {
    if (!frets) continue;
    const strs = [...frets].reverse().map(f => f == null ? 'x' : f).join(' ');
    const on = frets.filter(f => f != null), pos = on.filter(f => f > 0);
    const props = [];
    if (Math.max(...on) > 5) props.push(`firstfret ${Math.min(...pos)}`);
    const low = on[0];
    if (pos.length && low === Math.min(...on) && low > 0 && frets[5] === low) props.push(`barre ${low}`);
    head.push(`\\chord (${q(name)} ${strs})${props.length ? ` {${props.join(' ')}}` : ''}`);
  }
  if (!bars.length) lines.push(`\\ts ${num} ${den} r.1 |`);
  return { tex: head.join('\n') + '\n' + lines.join('\n'), bars, warnings: [...new Set(warnings)] };
}
