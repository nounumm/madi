// 악보 만들기 화면. 코드 진행과 스트로크 패턴을 넣으면 alphaTab으로 Guitar Pro 같은 기타 TAB 악보를 그리고,
// A4 PDF와 마디 위치(자동 넘김용)를 만들어 보관함에 넘긴다. alphaTab은 이 화면을 처음 열 때 불러온다.
import { icon } from './icons.js';
import { compress } from './analyze.js';
import { fretsText, parseChord } from './chords.js';
import { TIMES, timeInfo, newSource, normalize, newSection, newId, resizeSteps, presets, defaultSteps, usedChords, buildTex, playSeq, splitBar } from './sheet.js';

const $ = id => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || (v === false && !(k in e))) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(x => x != null && x !== false));
  return e;
}

// A4 한 쪽을 화면 px(96dpi)로. 악보는 이 폭에 맞춰 줄을 나누고, PDF는 pt로 바꿔 적는다
const PAGE_W = 794, PAGE_H = 1123, PT = 595.28 / PAGE_W;
const PDF_PX = 2400;  // PDF 한 쪽 가로 픽셀 (아이패드 화면에서 흐리지 않게)
const NAMES = ['인트로', '벌스', '프리코러스', '코러스', '브릿지', '간주', '아웃트로'];
const CYCLE = { strum: { '-': 'D', D: 'U', U: 'X', X: '-' }, finger: { '-': 'B', B: 'T', T: 'P', P: 'S', S: '-' } };
// SUIT 글꼴의 ↓↑ 글자는 ∨∧처럼 보여서 화살표는 아이콘으로 그린다
const STROKE_ICON = { D: 'arrow-down', U: 'arrow-up', X: 'x' };
// 핑거 칸: 위 점 셋 = 윗줄 화음, 아래 큰 점 = 베이스, 아래 × = 슬랩
const TOP = '<circle cx="6" cy="6" r="2.2"/><circle cx="12" cy="6" r="2.2"/><circle cx="18" cy="6" r="2.2"/>';
const BASS = '<circle cx="12" cy="17.5" r="3.4"/>', SLAP = '<path d="M8.5 14l7 7M15.5 14l-7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
const FINGER_SVG = { B: BASS, T: TOP, P: TOP + BASS, S: TOP + SLAP };
const slotIcon = (s, size) => STROKE_ICON[s] ? icon(STROKE_ICON[s], size)
  : FINGER_SVG[s] ? `<svg class="icon" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor">${FINGER_SVG[s]}</svg>` : '';
// 패턴을 박마다 묶은 작은 그림 줄 (자주 쓰는 패턴 버튼용)
const patternHtml = (steps, perBeat) => {
  const groups = [];
  for (let i = 0; i < steps.length; i += perBeat) groups.push(`<span>${[...steps.slice(i, i + perBeat)].map(c => c === '-' ? '<i></i>' : slotIcon(c, 14)).join('')}</span>`);
  return groups.join('');
};

let at = null;
async function loadAlphaTab() {
  if (at) return at;
  at = await import('./vendor/alphaTab.min.mjs');
  // 가사와 피킹 기호(⊓ V)는 alphaTab이 TAB 위에 고정해 두고 설정이 없어서, 그리기 목록에서 자리를 TAB 아래로 옮긴다 (alphaTab 1.9.0 기준)
  const below = { EffectLyrics: 3, EffectPickStroke: 1 };
  for (const f of at.Environment.defaultRenderers || []) {
    if (!(f.effectBands || []).some(b => b.effect && b.effect.effectId === 'EffectLyrics')) continue;  // 가사가 등록된 목록 = TAB
    for (const b of f.effectBands || []) if (b.effect && below[b.effect.effectId] != null) b.mode = below[b.effect.effectId];
  }
  return at;
}
const atSettings = scale => ({
  core: { fontDirectory: new URL('./vendor/font/', import.meta.url).href, useWorkers: false, enableLazyLoading: false, engine: 'html5' },
  // 마지막 줄도 오른쪽 끝까지 늘린다 (alphaTab 기본은 늘리지 않음)
  display: { layoutMode: 'page', scale, justifyLastSystem: true, resources: { titleFont: 'bold 30px SUIT' } },
  // TAB에는 박 꼬리를 그리지 않는다. 다운·업은 TAB 아래 ⊓ V, 박은 오선을 켜면 오선에
  notation: { rhythmMode: 'hidden', elements: { effectDynamics: false, trackNames: false, guitarTuning: false } },
  player: { enablePlayer: false }
});

let src = null, opts = null, dirty = false, preview = null, stale = true, timer = null, busy = false;

const render = (api, tex) => api.tex(tex);

export function openMaker(o) {
  opts = o;
  src = o.source ? normalize(structuredClone(o.source)) : newSource();
  if (o.title && !src.title) src.title = o.title;
  dirty = false; stale = true;
  $('mkHead').textContent = o.source ? '악보 편집' : '악보 만들기';
  $('mkSave').textContent = o.source ? '저장' : '보관함에 저장';
  setTab('form');
  renderForm();
  $('maker').hidden = false;
  $('mkForm').scrollTop = 0;
  schedule(0);
}

function close() {
  clearTimeout(timer);
  if (preview) { preview.destroy(); preview = null; }
  $('mkSheet').replaceChildren(); $('mkMsg').replaceChildren();
  $('maker').hidden = true;
  opts.onClose();
}

// ---------- 입력 ----------

const changed = (rebuild = false) => { dirty = true; if (rebuild) renderForm(); schedule(); };
const ti = () => timeInfo(src.time, src.grid);

function field(label, control) { return h('label', { class: 'mk-field' }, h('span', {}, label), control); }
function select(options, value, onchange, aria) {
  const s = h('select', { onchange: e => onchange(e.target.value), 'aria-label': aria });
  for (const [v, t] of options) s.append(h('option', { value: v, selected: String(v) === String(value) }, t));
  return s;
}
const iconBtn = (name, label, onclick, off = false) => h('button', { class: 'ghost mk-icon', html: icon(name, 16), 'aria-label': label, title: label, onclick, disabled: off });
const toggle = (label, on, onclick) => h('button', { class: 'tog mk-tog', 'aria-pressed': String(!!on), onclick }, h('span', {}, label), h('i', { class: 'sw' }));
const seg = (options, value, onpick, aria) => h('div', { class: 'seg', role: 'radiogroup', 'aria-label': aria },
  options.map(([v, t]) => h('button', { role: 'radio', 'aria-checked': String(v === value), 'aria-selected': String(v === value), onclick: () => v !== value && onpick(v) }, t)));
const textIn = (label, value, set, ph = '') => field(label, h('input', { value, placeholder: ph, autocomplete: 'off', oninput: e => { set(e.target.value); changed(); } }));

function renderForm() {
  const f = $('mkForm');
  const keep = f.scrollTop;
  f.replaceChildren(infoCard(), patternCard(), ...src.sections.map(sectionCard), h('button', { class: 'mk-add', onclick: addSection, html: icon('plus', 16) + '파트 추가' }),
    jumpCard(), chordCard(), h('datalist', { id: 'mkNames' }, NAMES.map(n => h('option', { value: n }))));
  f.scrollTop = keep;
}

function infoCard() {
  const setTime = (time, grid) => {
    const old = src.grid, slots = timeInfo(time, grid).slots;
    src.patterns.forEach(p => { p.steps = resizeSteps(p.steps, old, grid, slots); });
    src.time = time; src.grid = grid; changed(true);
  };
  return h('section', { class: 'panel-card mk-card' },
    h('h2', {}, '곡 정보'),
    textIn('제목', src.title, v => { src.title = v; }, '제목 없음'),
    h('div', { class: 'mk-row three' },
      textIn('부제', src.subtitle, v => { src.subtitle = v; }, 'Guitar Score'),
      textIn('아티스트', src.artist, v => { src.artist = v; }),
      textIn('편곡', src.arranger, v => { src.arranger = v; })),
    h('div', { class: 'mk-row' },
      field('박자', select(TIMES.map(t => [t, t]), src.time, v => setTime(v, src.grid), '박자')),
      field('BPM', h('input', { type: 'number', inputMode: 'numeric', min: 20, max: 300, value: src.bpm,
        onchange: e => { src.bpm = Math.min(300, Math.max(20, Math.round(+e.target.value) || 90)); e.target.value = src.bpm; changed(); } })),
      field('카포', select([[0, '없음'], ...Array.from({ length: 9 }, (_, i) => [i + 1, `${i + 1}프렛`])], src.capo, v => { src.capo = +v; changed(); }, '카포')),
      field('패턴 칸', select([[8, '8분'], [16, '16분']], src.grid, v => setTime(src.time, +v), '패턴 칸'))),
    toggle('오선 같이 보기', src.notation, e => { src.notation = !src.notation; e.currentTarget.setAttribute('aria-pressed', String(src.notation)); changed(); }));
}

function patternCard() {
  const { slots, perBeat } = ti();
  const rows = src.patterns.map(p => {
    const cells = [...p.steps].map((c, i) => {
      const b = h('button', { class: 'mk-slot' + (i % perBeat === 0 && i ? ' beat' : ''), 'aria-label': `${i + 1}번째 칸` });
      const paint = () => { const s = p.steps[i]; b.dataset.s = s; b.replaceChildren(h('b', { html: slotIcon(s, 20) }), h('small', {}, i % perBeat === 0 ? String(i / perBeat + 1) : '·')); };
      b.onclick = () => { p.steps = p.steps.slice(0, i) + (CYCLE[p.kind][p.steps[i]] || '-') + p.steps.slice(i + 1); paint(); changed(); };
      paint();
      return b;
    });
    const pre = presets(p.kind, slots);
    const chips = pre.length ? h('div', { class: 'mk-presets' }, h('span', {}, '자주 쓰는 패턴'),
      pre.map(s => h('button', { class: 'mk-chip' + (s === p.steps ? ' on' : ''), html: patternHtml(s, perBeat), 'aria-label': `패턴 ${p.id}을 ${s}로`, onclick: () => { p.steps = s; changed(true); } }))) : null;
    const del = src.patterns.length > 1 ? iconBtn('trash-2', `패턴 ${p.id} 삭제`, () => {
      src.patterns = src.patterns.filter(x => x !== p);
      src.sections.forEach(s => { if (s.pattern === p.id) s.pattern = src.patterns[0].id; });
      changed(true);
    }) : null;
    return h('div', { class: 'mk-pattern' },
      h('div', { class: 'mk-phead' }, h('b', {}, `패턴 ${p.id}`),
        seg([['strum', '스트로크'], ['finger', '핑거']], p.kind, k => { p.kind = k; p.steps = defaultSteps(k, slots); changed(true); }, `패턴 ${p.id} 종류`),
        h('span', { class: 'spacer' }),
        toggle('P.M.', p.pm, e => { p.pm = !p.pm; e.currentTarget.setAttribute('aria-pressed', String(p.pm)); changed(); }), del),
      h('div', { class: 'mk-slots', style: `grid-template-columns: repeat(${slots}, 1fr)` }, cells),
      chips);
  });
  const free = 'ABCDEF'.split('').find(id => !src.patterns.some(p => p.id === id));
  return h('section', { class: 'panel-card mk-card' },
    h('h2', {}, '패턴'),
    h('p', { class: 'mk-help', html: `스트로크: 칸을 누를 때마다 ${icon('arrow-down', 13)}다운, ${icon('arrow-up', 13)}업, ${icon('x', 13)}뮤트, 빈칸 순서로 바뀝니다.<br>`
      + `핑거: ${slotIcon('B', 13)}베이스 한 음, ${slotIcon('T', 13)}윗줄 화음, ${slotIcon('P', 13)}둘 다, ${slotIcon('S', 13)}슬랩+윗줄, 빈칸 순서입니다. 빈칸은 앞 소리를 이어서 울립니다. P.M.은 팜 뮤트입니다.` }),
    rows,
    free ? h('button', { class: 'mk-add', html: icon('plus', 16) + '패턴 추가', onclick: () => { const l = src.patterns.at(-1); src.patterns.push({ id: free, kind: l.kind, steps: l.steps, pm: false }); changed(true); } }) : null);
}

// 가사 칸: 절마다 하나, 한 줄 = 한 마디. 붙여 넣으면 줄 순서대로 마디에 들어간다
// (Firestore에 올라가서 절은 { bars: [...] } 객체로 둔다)
function lyricBox(sec, L, rep, first) {
  const lines = () => (sec.lyrics[L] ? sec.lyrics[L].bars : []);
  const count = () => { const ls = lines(); let n = ls.length; while (n && !ls[n - 1].trim()) n--; return n; };
  const note = h('small');
  const paint = () => {
    const over = count() - sec.bars.length;
    note.className = over > 0 ? 'bad' : '';
    note.textContent = over > 0 ? `가사가 ${over}줄 많습니다. 마디를 늘리거나 줄을 합쳐 주세요` : `${count()}줄 / ${sec.bars.length}마디`;
  };
  const box = h('textarea', {
    value: lines().join('\n'), rows: Math.min(12, Math.max(3, count() + 1)), spellcheck: false, autocomplete: 'off',
    placeholder: `${first}마디부터 한 줄에 한 마디씩 적습니다.\n빈 줄은 가사 없는 마디입니다.`, 'aria-label': rep > 1 ? `${L + 1}절 가사` : '가사',
    oninput: e => {
      while (sec.lyrics.length <= L) sec.lyrics.push({ bars: [] });
      sec.lyrics[L].bars = e.target.value.split('\n');
      e.target.rows = Math.min(12, Math.max(3, count() + 1));
      paint(); changed();
    }
  });
  paint();
  return h('label', { class: 'mk-field' }, h('span', {}, rep > 1 ? `${L + 1}절 가사` : '가사'), box, note);
}

function sectionCard(sec, si) {
  const first = src.sections.slice(0, si).reduce((n, s) => n + s.bars.length, 0) + 1;
  const n = sec.bars.length, rep = sec.repeat, k = rep > 1 && n >= 2 * sec.ending + 1 ? sec.ending : 0;
  const move = d => { const j = si + d; [src.sections[si], src.sections[j]] = [src.sections[j], src.sections[si]]; changed(true); };
  const lines = sec.lyricsOn ? rep : 0;
  const tag = bi => !k || bi < n - 2 * k ? null : bi < n - k ? `${Array.from({ length: rep - 1 }, (_, i) => i + 1).join('.')}.` : `${rep}.`;
  const cells = sec.bars.map((bar, bi) => {
    const input = h('input', {
      class: 'mk-chordin', value: bar, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': `${first + bi}마디 코드`, enterKeyHint: 'next',
      oninput: e => { sec.bars[bi] = e.target.value; changed(); refreshChords(); },
      onblur: e => { const v = splitBar(e.target.value).map(t => (parseChord(t) || { name: t }).name).join(' '); if (v !== e.target.value) { e.target.value = sec.bars[bi] = v; changed(); } },
      onkeydown: e => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const next = e.target.closest('.mk-cell').nextElementSibling;
        if (next) next.querySelector('.mk-chordin').focus();
        else { sec.bars.push(''); changed(true); focusBar(si, sec.bars.length - 1); }
      }
    });
    const t = tag(bi);
    return h('div', { class: 'mk-cell' + (t ? ' volta' : '') }, h('span', {}, first + bi), t ? h('em', {}, t) : null, input);
  });
  const endings = [[0, '괄호 없음'], ...[1, 2, 3, 4].filter(x => n >= 2 * x + 1).map(x => [x, `끝 ${x}마디씩`])];
  return h('section', { class: 'panel-card mk-card mk-sec' },
    h('div', { class: 'mk-shead' },
      h('input', { class: 'mk-sname', value: sec.name, placeholder: '파트 이름', list: 'mkNames', autocomplete: 'off', 'aria-label': '파트 이름', oninput: e => { sec.name = e.target.value; changed(); refreshJump(); } }),
      h('div', { class: 'mk-tools' },
        iconBtn('chevron-up', '위로', () => move(-1), si === 0),
        iconBtn('chevron-down', '아래로', () => move(1), si === src.sections.length - 1),
        iconBtn('copy', '복제', () => { src.sections.splice(si + 1, 0, { ...structuredClone(sec), id: newId() }); changed(true); }),
        src.sections.length > 1 ? iconBtn('trash-2', '삭제', () => {
          src.sections.splice(si, 1);
          for (const key of ['segno', 'from', 'fine', 'toCoda', 'coda']) if (src.jump[key] === sec.id) src.jump[key] = '';
          changed(true);
        }) : null)),
    h('div', { class: 'mk-row ' + (rep > 1 ? 'three' : 'two') },
      field('패턴', select(src.patterns.map(p => [p.id, `패턴 ${p.id}`]), sec.pattern, v => { sec.pattern = v; changed(); }, '패턴')),
      field('반복', select([[1, '반복 없음'], [2, '2번'], [3, '3번'], [4, '4번']], rep, v => { sec.repeat = +v; changed(true); }, '반복')),
      rep > 1 ? field(rep > 2 ? `${Array.from({ length: rep - 1 }, (_, i) => i + 1).join('.')}. / ${rep}. 괄호` : '1·2번 괄호',
        select(endings, k, v => { sec.ending = +v; changed(true); }, '괄호')) : null),
    h('div', { class: 'mk-bars' }, cells),
    lines ? h('div', { class: 'mk-lyrics' }, Array.from({ length: lines }, (_, L) => lyricBox(sec, L, rep, first))) : null,
    h('div', { class: 'mk-barbtns' },
      h('button', { html: icon('plus', 16) + '마디', onclick: () => { sec.bars.push(''); changed(true); focusBar(si, sec.bars.length - 1); } }),
      n > 1 ? h('button', { html: icon('minus', 16) + '마디', onclick: () => {
        sec.bars.pop();
        while (sec.ending && sec.bars.length < 2 * sec.ending + 1) sec.ending--;  // 괄호가 마디보다 길어지지 않게
        changed(true);
      } }) : null,
      h('button', { class: sec.lyricsOn ? 'on' : '', 'aria-pressed': String(!!sec.lyricsOn), onclick: () => { sec.lyricsOn = !sec.lyricsOn; changed(true); } }, sec.lyricsOn ? '가사 숨기기' : '가사'),
      h('span', { class: 'mk-count' }, `${n}마디${rep > 1 ? ` × ${rep}번` : ''}`)));
}
function focusBar(si, bi) { const c = $('mkForm').querySelectorAll('.mk-sec')[si]; c && c.querySelectorAll('.mk-chordin')[bi].focus(); }

function addSection() {
  const last = src.sections.at(-1);
  const used = new Set(src.sections.map(s => s.name));
  src.sections.push(newSection(NAMES.find(n => !used.has(n)) || '', last ? last.pattern : src.patterns[0].id));
  changed(true);
  focusBar(src.sections.length - 1, 0);
}

// 되돌아가기: 세뇨·D.S.·D.C.·Fine·Coda. 파트는 id로 가리켜서 순서를 바꿔도 따라간다
function jumpCard() {
  const j = src.jump;
  const parts = [['', '고르기'], ...src.sections.map((s, i) => [s.id, s.name || `파트 ${i + 1}`])];
  const pick = (label, key) => field(label, select(parts, j[key], v => { j[key] = v; changed(); }, label));
  const kids = [field('되돌아가기', select([['none', '없음'], ['DC', '처음으로 (D.C.)'], ['DS', '세뇨로 (D.S.)']], j.kind, v => { j.kind = v; changed(true); }, '되돌아가기'))];
  if (j.kind !== 'none') {
    kids.push(h('div', { class: 'mk-row two' }, j.kind === 'DS' ? pick('세뇨 (파트 시작)', 'segno') : null, pick(`${j.kind === 'DS' ? 'D.S.' : 'D.C.'} (파트 끝)`, 'from')));
    kids.push(field('끝내기', select([['none', '끝까지'], ['fine', 'Fine에서 끝'], ['coda', 'Coda로 건너뛰기']], j.end, v => { j.end = v; changed(true); }, '끝내기')));
    if (j.end === 'fine') kids.push(pick('Fine (파트 끝)', 'fine'));
    if (j.end === 'coda') kids.push(h('div', { class: 'mk-row two' }, pick('To Coda (파트 끝)', 'toCoda'), pick('Coda (파트 시작)', 'coda')));
    kids.push(h('p', { class: 'mk-help' }, '되돌아간 뒤에는 반복 없이 마지막 괄호로 칩니다.'));
  }
  return h('section', { class: 'panel-card mk-card mk-jump', id: 'mkJump' }, h('h2', {}, '되돌아가기 (D.S.·D.C.)'), kids);
}
let jumpTimer = null;
function refreshJump() {
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => { const old = $('mkJump'); if (old && !old.contains(document.activeElement)) old.replaceWith(jumpCard()); }, 500);
}

function chordCard() {
  const list = usedChords(src);
  const rows = list.map(c => {
    const status = !c.valid ? ['bad', '코드 이름을 읽지 못했습니다'] : c.custom ? (c.own ? ['', '직접 넣은 운지'] : ['bad', '운지를 읽지 못했습니다'])
      : !c.auto ? ['bad', '운지를 모릅니다. 직접 넣어 주세요'] : c.auto.approx ? ['warn', '비슷한 운지로 그렸습니다'] : ['', '기본 운지'];
    return h('div', { class: 'mk-chord' },
      h('b', {}, c.name),
      c.valid ? h('input', { value: src.shapes[c.name] || '', placeholder: c.auto ? fretsText(c.auto.frets) : 'x32010', autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
        'aria-label': `${c.name} 운지`,
        oninput: e => { const v = e.target.value.trim(); if (v) src.shapes[c.name] = v; else delete src.shapes[c.name]; changed(); },
        onchange: () => refreshChords() }) : h('span'),
      h('small', { class: status[0] }, status[1]));
  });
  return h('section', { class: 'panel-card mk-card', id: 'mkChords' },
    h('h2', {}, '코드 운지'),
    h('p', { class: 'mk-help' }, '6번 줄(굵은 줄)부터 1번 줄 순서로 적습니다. x는 치지 않는 줄이고, 10프렛이 넘으면 「x 10 12 12 12 10」처럼 띄어 씁니다. 비워 두면 기본 운지를 씁니다.'),
    rows.length ? rows : h('p', { class: 'mk-help' }, '마디 칸에 코드를 적으면 여기에 나옵니다.'));
}
let chordTimer = null;
function refreshChords() {
  clearTimeout(chordTimer);
  chordTimer = setTimeout(() => {
    const old = $('mkChords');
    if (old && !old.contains(document.activeElement)) old.replaceWith(chordCard());
  }, 500);
}

// ---------- 미리보기 ----------

function schedule(ms = 400) {
  stale = true;
  clearTimeout(timer);
  timer = setTimeout(updatePreview, ms);
}
const previewShown = () => getComputedStyle($('mkPreview')).display !== 'none';

async function updatePreview() {
  if (!previewShown()) return;  // 좁은 화면에서 입력 탭을 보고 있으면 미리보기 탭을 열 때 그린다
  stale = false;
  const r = buildTex(src);
  showWarnings(r.warnings);
  try {
    await loadAlphaTab();
    await document.fonts.load('bold 30px SUIT').catch(() => {});
    if (!preview) {
      preview = new at.AlphaTabApi($('mkSheet'), atSettings(1));
      preview.postRenderFinished.on(fit);
      preview.error.on(e => showError(e));
    }
    render(preview, r.tex);
  } catch (e) { showError(e); }
}
function showWarnings(list) {
  $('mkMsg').replaceChildren(...list.map(w => h('p', { class: 'warn' }, w)));
}
function showError(e) {
  $('mkMsg').append(h('p', { class: 'bad' }, '악보를 그리지 못했습니다: ' + (e && (e.message || e))));
}
function fit() {
  const avail = $('mkPreview').clientWidth - 32;
  if (avail <= 0) return;
  const k = Math.min(1, avail / PAGE_W);
  const sheet = $('mkSheet');
  $('mkScale').style.transform = `scale(${k})`;
  $('mkFit').style.width = PAGE_W * k + 'px';
  $('mkFit').style.height = sheet.offsetHeight * k + 'px';
}
new ResizeObserver(() => { if (!$('maker').hidden) fit(); }).observe($('mkPreview'));

function setTab(tab) {
  $('mkBody').dataset.tab = tab;
  for (const [id, t] of [['mkTabForm', 'form'], ['mkTabPreview', 'preview']]) $(id).setAttribute('aria-selected', String(t === tab));
  if (tab === 'preview' && stale) schedule(0); else fit();
}
$('mkTabForm').onclick = () => setTab('form');
$('mkTabPreview').onclick = () => setTab('preview');
matchMedia('(min-width: 960px)').addEventListener('change', () => { if (!$('maker').hidden && stale) schedule(0); });

// ---------- PDF ----------

// 화면 밖에서 크게 다시 그려 A4 쪽으로 나누고, 마디 위치를 같은 좌표(pt)로 적는다
async function makePdf() {
  await loadAlphaTab();
  await document.fonts.load('bold 30px SUIT').catch(() => {});
  const r = buildTex(src);
  const dpr = window.devicePixelRatio || 1;
  const S = PDF_PX / (PAGE_W * dpr);
  const box = h('div', { style: `position:fixed;left:-100000px;top:0;width:${PAGE_W * S}px;background:#fff` });
  document.body.append(box);
  const api = new at.AlphaTabApi(box, atSettings(S));
  try {
    await new Promise((res, rej) => { api.postRenderFinished.on(res); api.error.on(rej); render(api, r.tex); });
    const lk = api.boundsLookup;
    const base = box.getBoundingClientRect();
    // 좌표는 모두 A4 폭(794) 기준으로 맞춘다
    const parts = [...box.querySelectorAll('canvas')].map(c => {
      const b = c.getBoundingClientRect();
      return { c, x: (b.left - base.left) / S, y: (b.top - base.top) / S, w: b.width / S, h: b.height / S };
    }).filter(p => p.w > 0 && p.h > 0);
    const systems = lk.staffSystems;
    if (!systems.length) throw new Error('마디가 없습니다');
    const end = Math.max(...parts.map(p => p.y + p.h));
    const starts = [0, ...systems.slice(1).map(s => s.realBounds.y / S)];
    const blocks = starts.map((y0, i) => ({ y0, y1: i + 1 < starts.length ? starts[i + 1] : end, sys: systems[i] }));

    // 줄(시스템) 단위로 쪽을 나눈다. 둘째 쪽부터 위 여백
    const TOP = 48, BOTTOM = PAGE_H - 56;
    const pages = [[]];
    let cur = 0;
    for (const b of blocks) {
      const hgt = b.y1 - b.y0;
      if (cur + hgt > BOTTOM && pages.at(-1).length) { pages.push([]); cur = TOP; }
      b.page = pages.length - 1; b.dy = cur - b.y0;
      pages.at(-1).push(b); cur += hgt;
    }

    const { num, den } = ti();
    const measures = [];
    for (const b of blocks) for (const mb of b.sys.bars) {
      const real = mb.realBounds, line = mb.lineAlignedBounds, sys = b.sys.realBounds;
      const top = line.y / S, bot = (line.y + line.h) / S;
      measures[mb.index] = {
        page: b.page, x0: real.x / S * PT, x1: (real.x + real.w) / S * PT, y0: (top + b.dy) * PT, y1: (bot + b.dy) * PT,
        pad_top: Math.min(40, (top - sys.y / S) * PT), pad_bot: Math.min(45, ((sys.y + sys.h) / S - bot) * PT),
        num, den, tempo: src.bpm
      };
    }
    if (measures.length !== r.bars.length || measures.some(m => !m)) throw new Error(`마디 위치를 다 찾지 못했습니다 (${measures.filter(Boolean).length}/${r.bars.length})`);

    const k = S * dpr;
    const images = [];
    for (let p = 0; p < pages.length; p++) {
      const c = document.createElement('canvas');
      c.width = Math.round(PAGE_W * k); c.height = Math.round(PAGE_H * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      for (const b of pages[p]) for (const s of parts) {
        const a = Math.max(b.y0, s.y), z = Math.min(b.y1, s.y + s.h);
        if (z <= a) continue;
        const ry = s.c.height / s.h;
        g.drawImage(s.c, 0, (a - s.y) * ry, s.c.width, (z - a) * ry, s.x * k, (a + b.dy) * k, s.w * k, (z - a) * k);
      }
      if (pages.length > 1) {
        g.fillStyle = '#71717a'; g.font = `${11 * k}px SUIT, sans-serif`; g.textAlign = 'center';
        g.fillText(`${p + 1} / ${pages.length}`, c.width / 2, (PAGE_H - 24) * k);
      }
      const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.9));
      images.push({ w: c.width, h: c.height, data: new Uint8Array(await blob.arrayBuffer()) });
      c.width = c.height = 0;  // 아이패드 캔버스 메모리를 바로 돌려준다
    }
    const title = src.title.trim() || '제목 없음';
    const analysis = {
      pages: pages.map(() => ({ w: 595.28, h: 841.89 })), measures, found: ['직접 만든 악보'], warnings: [],
      bpm: src.bpm, order: compress(playSeq(src)), made: true
    };
    return { pdf: writePdf(images, title), analysis, source: structuredClone(src), title, bpm: src.bpm };
  } finally {
    api.destroy(); box.remove();
  }
}

// JPEG 쪽 그림만 든 PDF
function writePdf(images, title) {
  const enc = new TextEncoder();
  const chunks = [], offsets = [];
  let len = 0;
  const add = x => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
  const obj = (n, dict, stream) => {
    offsets[n] = len;
    add(`${n} 0 obj\n${dict}\n`);
    if (stream) { add('stream\n'); add(stream); add('\nendstream\n'); }
    add('endobj\n');
  };
  // 제목은 UTF-16BE 16진수로 (한글 제목)
  const hex = s => 'FEFF' + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  add('%PDF-1.4\n%âãÏÓ\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${images.map((_, i) => `${4 + 3 * i} 0 R`).join(' ')}] /Count ${images.length} >>`);
  obj(3, `<< /Title <${hex(title)}> /Producer (Madi) >>`);
  images.forEach((im, i) => {
    const p = 4 + 3 * i;
    const draw = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`);
    obj(p + 1, `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>`, im.data);
    obj(p + 2, `<< /Length ${draw.length} >>`, draw);
  });
  const size = 4 + 3 * images.length, xref = len;
  let x = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let i = 1; i < size; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  add(x + `trailer\n<< /Size ${size} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

// ---------- 저장·내보내기·나가기 ----------

async function run(label, fn) {
  if (busy) return;
  busy = true;
  for (const id of ['mkSave', 'mkExport', 'mkBack']) $(id).disabled = true;
  const note = h('p', { class: 'mk-busy' }, label);
  $('mkMsg').prepend(note);
  try { await fn(); }
  catch (e) { showError(e); }
  finally {
    busy = false; note.remove();
    for (const id of ['mkSave', 'mkExport', 'mkBack']) $(id).disabled = false;
  }
}

$('mkSave').onclick = () => run('PDF 만드는 중…', async () => {
  if (!src.sections.some(s => s.bars.some(b => splitBar(b).length))) throw new Error('마디 칸에 코드를 하나 이상 적어 주세요');
  const r = await makePdf();
  await opts.onSave(r);
  dirty = false;
  close();
});

$('mkExport').onclick = () => run('PDF 만드는 중…', async () => {
  const r = await makePdf();
  const file = new File([r.pdf], `${r.title.replace(/[\\/:*?"<>|]/g, '_')}.pdf`, { type: 'application/pdf' });
  // 아이패드는 공유 시트(파일에 저장 등), 맥은 바로 내려받기
  if (matchMedia('(hover: none)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: r.title }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
});

let armTimer = null;
$('mkBack').onclick = () => {
  const b = $('mkBack');
  if (!dirty || b.classList.contains('armed')) { clearTimeout(armTimer); b.classList.remove('armed'); b.innerHTML = icon('chevron-left', 18) + '보관함'; close(); return; }
  b.classList.add('armed'); b.textContent = '저장 안 하고 나갈까요?';
  armTimer = setTimeout(() => { b.classList.remove('armed'); b.innerHTML = icon('chevron-left', 18) + '보관함'; }, 3000);
};
$('mkBack').innerHTML = icon('chevron-left', 18) + '보관함';

// 시험용 손잡이
window.scoreMaker = { get source() { return src; }, makePdf, buildTex: () => buildTex(src) };
