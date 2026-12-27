// The hands-on part of some tools: picking pages, moving them, signing, cropping, and the QR preview.
// Each takes ({ el, bar, item, values, refresh }) and returns { collect, option, close }.
import { h, icon, sheet, sortable, clamp, clock, toast, explain, Say, choices, plural } from './ui.js';
import * as pdfs from './pdfs.js';
import * as images from './images.js';
import { pad, INK } from './pad.js';
export { crop } from './crop.js';

/** Fills in page pictures only when they're about to be seen. */
function lazily(item) {
  const watch = new IntersectionObserver(seen => {
    for (const s of seen) if (s.isIntersecting) {
      watch.unobserve(s.target);
      const img = s.target.querySelector('img');
      pdfs.thumb(item, Number(s.target.dataset.page)).then(u => { if (u) img.src = u; img.classList.add('in'); }).catch(e => console.warn(e));
    }
  }, { rootMargin: '300px' });
  return watch;
}

function pageCell(index, extra) {
  return h('button', { cls: 'page', 'data-page': String(index), 'data-item': '', ...extra },
    h('span', { cls: 'sheetpic' }, h('img', { alt: '', draggable: false })), h('span', { cls: 'no' }, String(index + 1)));
}

// ------------------------------------------------------------ picking pages

export async function pick({ el, item, values }) {
  const count = (await pdfs.view(item)).numPages, watch = lazily(item);
  const chosen = item.picked ??= new Set();
  const typed = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', placeholder: '1-3, 5', 'aria-label': 'Page numbers' });
  const says = h('p', { cls: 'hint' });
  const cells = Array.from({ length: count }, (_, i) => pageCell(i, { onclick: () => { chosen.has(i) ? chosen.delete(i) : chosen.add(i); draw(true); } }));
  const short = () => {
    const l = [...chosen].sort((a, b) => a - b), parts = [];
    for (let i = 0; i < l.length; i++) { const a = i; while (l[i + 1] === l[i] + 1) i++; parts.push(a === i ? `${l[a] + 1}` : `${l[a] + 1}-${l[i] + 1}`); }
    return parts.join(', ');
  };
  function draw(write) {
    cells.forEach((c, i) => c.setAttribute('aria-pressed', String(chosen.has(i))));
    says.textContent = `${chosen.size} of ${plural(count, 'page')} chosen`;
    if (write) typed.value = short();
  }
  typed.oninput = () => { try { const l = typed.value.trim() ? pdfs.parsePages(typed.value, count) : []; chosen.clear(); l.forEach(i => chosen.add(i)); draw(false); } catch (e) { says.textContent = e.message; } };
  const tap = h('div', { cls: 'stack' }, h('label', { cls: 'field' }, h('span', {}, 'Tap pages, or type their numbers'), typed), says, h('div', { cls: 'pages' }, cells));
  const other = h('p', { cls: 'hint' });
  const show = () => {
    tap.hidden = values.mode !== 'pick';
    other.hidden = !tap.hidden;
    const step = values.mode === 'each' ? 1 : Math.max(1, Math.round(Number(values.every)) || 1);
    other.textContent = `${plural(count, 'page')} will become ${plural(Math.ceil(count / step), 'file')}.`;
  };
  el.append(other, tap);
  cells.forEach(c => watch.observe(c));
  draw(true);
  show();
  return { collect: () => ({ picked: [...chosen].sort((a, b) => a - b) }), option: show, close: () => watch.disconnect() };
}

// ------------------------------------------------------------ moving pages

export async function arrange({ el, bar, item }) {
  const count = (await pdfs.view(item)).numPages, watch = lazily(item);
  const pages = item.order ??= Array.from({ length: count }, (_, i) => ({ index: i, turn: 0, out: false }));
  let on = null;
  const cells = new Map(pages.map(p => [p, pageCell(p.index, { onclick: () => { on = on === p ? null : p; draw(); } })]));
  const grid = h('div', { cls: 'pages moving' });
  const move = (from, to) => { if (to < 0 || to >= pages.length) return; pages.splice(to, 0, ...pages.splice(from, 1)); draw(true); };
  const tool = (ic, text, act) => h('button', { cls: 'tool', onclick: act }, icon(ic), h('span', {}, text));
  function draw(placed) {
    if (placed !== undefined || !grid.children.length) grid.replaceChildren(...pages.map(p => cells.get(p)));
    for (const p of pages) {
      const c = cells.get(p);
      c.classList.toggle('out', p.out);
      c.setAttribute('aria-pressed', String(p === on));
      c.setAttribute('aria-label', `Page ${p.index + 1}${p.out ? ', taken out' : ''}`);
      c.querySelector('img').style.transform = p.turn ? `rotate(${p.turn}deg)${p.turn % 180 ? ' scale(.74)' : ''}` : '';
    }
    bar.replaceChildren(h('div', { cls: 'tools' }, on ? [
      tool('rotate-cw', 'Turn', () => { on.turn = (on.turn + 90) % 360; draw(); }),
      tool(on.out ? 'plus' : 'trash-2', on.out ? 'Put back' : 'Take out', () => { on.out = !on.out; draw(); }),
      tool('chevron-left', 'Earlier', () => move(pages.indexOf(on), pages.indexOf(on) - 1)),
      tool('chevron-right', 'Later', () => move(pages.indexOf(on), pages.indexOf(on) + 1)),
    ] : [
      tool('rotate-cw', 'Turn all', () => { pages.forEach(p => { p.turn = (p.turn + 90) % 360; }); draw(); }),
      tool('undo-2', 'Start over', () => { pages.sort((a, b) => a.index - b.index).forEach(p => { p.turn = 0; p.out = false; }); draw(true); }),
    ]));
  }
  const stop = sortable(grid, (from, to) => move(from, to));
  el.append(grid);
  draw(true);
  cells.forEach(c => watch.observe(c));
  return { collect: () => ({ pages: pages.filter(p => !p.out) }), close: () => { watch.disconnect(); stop(); } };
}

// ------------------------------------------------------------ signing

export async function sign({ el, bar, item }) {
  const doc = await pdfs.view(item), count = doc.numPages, marks = item.marks ??= [];
  let page = item.at ?? 0, on = null, big = false, turn = 0;
  const paper = h('div', { cls: 'paper' }), frame = h('div', { cls: 'frame' }, paper);
  const where = h('span', { cls: 'where' });

  async function show() {
    const mine = ++turn;
    item.at = page;
    where.textContent = `${page + 1} of ${count}`;
    prev.disabled = page === 0; next.disabled = page === count - 1;
    const s = await pdfs.shape(item, page);
    if (mine !== turn) return;
    paper.style.aspectRatio = `${s.w} / ${s.h}`;
    paper.style.width = big ? '230%' : '100%';
    const c = await pdfs.render(item, page, { width: Math.min(2400, paper.clientWidth * Math.min(3, devicePixelRatio || 1)) });
    if (mine !== turn) { images.letGo(c); return; }
    paper.querySelectorAll('canvas').forEach(x => { images.letGo(x); x.remove(); });
    paper.prepend(c);
    draw();
  }

  function draw() {
    paper.querySelectorAll('.mark').forEach(x => x.remove());
    for (const m of marks.filter(x => x.page === page)) {
      m.url ??= URL.createObjectURL(m.blob);
      const box = h('div', { cls: `mark${m === on ? ' on' : ''}`, tabindex: '0', role: 'img', 'aria-label': `${m.what}. Drag to move.` }, h('img', { src: m.url, alt: '', draggable: false }),
        h('button', { cls: 'gone', 'aria-label': `Remove ${m.what}`, onclick: () => { marks.splice(marks.indexOf(m), 1); on = null; draw(); } }, icon('x')), h('span', { cls: 'pull' }));
      const put = () => {
        const r = paper.clientWidth / paper.clientHeight, t = m.w / m.ratio * r;
        m.x = clamp(m.x, -m.w * .5, 1 - m.w * .5); m.y = clamp(m.y, -t * .5, 1 - t * .5);
        Object.assign(box.style, { left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, aspectRatio: String(m.ratio) });
      };
      box.onpointerdown = e => {
        if (e.target.closest('button')) return;
        e.preventDefault();
        const pull = Boolean(e.target.closest('.pull')), from = { x: e.clientX, y: e.clientY, mx: m.x, my: m.y, w: m.w }, wide = paper.clientWidth, tall = paper.clientHeight;
        box.setPointerCapture(e.pointerId);
        paper.querySelectorAll('.mark.on').forEach(x => x.classList.remove('on'));
        on = m; box.classList.add('on');
        box.onpointermove = v => {
          if (pull) m.w = clamp(from.w + (v.clientX - from.x) / wide, .03, 1.2); else { m.x = from.mx + (v.clientX - from.x) / wide; m.y = from.my + (v.clientY - from.y) / tall; }
          put();
        };
        box.onpointerup = box.onpointercancel = () => { box.onpointermove = null; };
      };
      box.onfocus = () => { on = m; paper.querySelectorAll('.mark.on').forEach(x => x.classList.remove('on')); box.classList.add('on'); };
      box.onkeydown = e => {
        const by = { ArrowLeft: [-.01, 0], ArrowRight: [.01, 0], ArrowUp: [0, -.01], ArrowDown: [0, .01] }[e.key];
        if (by) { e.preventDefault(); m.x += by[0]; m.y += by[1]; put(); } else if (e.key === '+' || e.key === '-') { m.w = clamp(m.w * (e.key === '+' ? 1.1 : .9), .03, 1.2); put(); } else if (e.key === 'Delete') { marks.splice(marks.indexOf(m), 1); draw(); }
      };
      put();
      paper.append(box);
    }
  }
  paper.addEventListener('pointerdown', e => { if (!e.target.closest('.mark') && on) { on = null; draw(); } });

  const add = (made, what, w) => {
    if (!made) return;
    // In the middle of what's on screen, so it's never added somewhere out of sight.
    const p = paper.getBoundingClientRect(), f = frame.getBoundingClientRect(), top = Math.max(p.top, 70), low = Math.min(p.bottom, innerHeight - 190);
    const x = ((Math.max(p.left, f.left) + Math.min(p.right, f.right)) / 2 - p.left) / p.width, y = ((top + low) / 2 - p.top) / p.height;
    if (big) w /= 2.3;
    on = { page, what, ...made, w, x: x - w / 2, y: y - w / made.ratio * p.width / p.height / 2 };
    marks.push(on);
    draw();
  };
  const text = value => sheet('Add text', close => {
    const input = h('input', { type: 'text', value: value || '', 'aria-label': 'Text', autocomplete: 'off' });
    let color = INK[0][0];
    return h('form', { cls: 'stack', onsubmit: e => { e.preventDefault(); if (input.value.trim()) close({ text: input.value.trim(), color }); } }, input, choices('ink', INK, color, v => { color = v; }), h('button', { cls: 'go big' }, 'Add it'));
  }).then(async a => { if (!a) return; const made = await pdfs.words(a.text, { color: a.color }); add(made, `Text “${a.text}”`, clamp(made.ratio * .035, .05, .9)); });

  const tool = (ic, label, act) => h('button', { cls: 'tool', onclick: act }, icon(ic), h('span', {}, label));
  const prev = h('button', { cls: 'round', 'aria-label': 'Page before', onclick: () => { page--; on = null; show().catch(e => toast(explain(e))); } }, icon('chevron-left'));
  const next = h('button', { cls: 'round', 'aria-label': 'Next page', onclick: () => { page++; on = null; show().catch(e => toast(explain(e))); } }, icon('chevron-right'));
  bar.replaceChildren(h('div', { cls: 'tools' },
    tool('signature', 'Signature', () => sheet('Your signature', pad).then(m => add(m, 'Signature', .36))),
    tool('type', 'Text', () => text()),
    tool('calendar', 'Date', () => text(new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }))),
    tool('zoom-in', 'Zoom', () => { big = !big; show().catch(e => toast(explain(e))); })));
  el.append(count > 1 && h('div', { cls: 'row between turner' }, prev, where, next) || '', frame);
  await show();
  return { collect: () => ({ marks }), close: () => { turn++; } };
}

// ------------------------------------------------------------ QR codes

export async function qr({ el, values }) {
  const { default: qrcode } = await import('../vendor/qrcode.js');
  qrcode.stringToBytes = s => [...new TextEncoder().encode(s)];
  const face = h('div', { cls: 'qr' });
  const make = () => {
    const code = qrcode(0, 'M');
    code.addData(values.text.trim(), 'Byte');
    try { code.make(); } catch { throw new Say('That’s too much text for one QR code. Shorten it.'); }
    return code;
  };
  const paint = (code, k) => {
    const n = code.getModuleCount(), c = images.canvas((n + 8) * k, (n + 8) * k), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k);
    return c;
  };
  const show = () => {
    if (!values.text?.trim()) { face.replaceChildren(h('span', { cls: 'hint' }, 'Your code shows up here as you type.')); return; }
    try { face.replaceChildren(paint(make(), 8)); } catch (e) { face.replaceChildren(h('span', { cls: 'bad' }, explain(e))); }
  };
  el.append(face);
  show();
  return {
    option: show,
    collect: () => ({
      code: async format => {
        if (!values.text.trim()) throw new Say('Type a link or some text first.');
        const code = make(), n = code.getModuleCount();
        if (format === 'png') return { name: 'QR code.png', blob: await images.encode(paint(code, Math.ceil(1000 / (n + 8))), 'image/png') };
        let path = '';
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
        return { name: 'QR code.svg', blob: new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${path}"/></svg>`], { type: 'image/svg+xml' }) };
      },
    }),
  };
}

// ------------------------------------------------------------ trimming

export async function trim({ el, bar, item }) {
  const url = URL.createObjectURL(item.file), view = h('video', { playsInline: true, preload: 'auto', 'aria-label': 'The video' });
  const gone = () => { view.pause(); view.removeAttribute('src'); view.load(); URL.revokeObjectURL(url); };
  view.src = url;
  try {
    await new Promise((ok, no) => {
      view.onloadedmetadata = ok; view.onerror = no; setTimeout(no, 15000);
      view.load(); // iPhones wait to be told
    });
  } catch { gone(); throw new Say(`${item.name} can’t be played on this phone, so it can’t be trimmed here. Try the Windows app.`); }
  if (!Number.isFinite(view.duration)) { // some recordings don't say how long they are until they've been read to the end
    await new Promise(ok => { view.ondurationchange = () => Number.isFinite(view.duration) && ok(); setTimeout(ok, 8000); view.currentTime = 1e7; });
    view.currentTime = 0;
  }
  const long = view.duration;
  if (!Number.isFinite(long) || !view.videoWidth) { gone(); throw new Say(`${item.name} can’t be trimmed here. Try the Windows app.`); }
  const span = item.span ??= { from: 0, to: long }, least = Math.min(.2, long / 2);
  const left = h('button', { cls: 'end from', role: 'slider', 'aria-label': 'Start' }), right = h('button', { cls: 'end to', role: 'slider', 'aria-label': 'End' });
  const inside = h('div', { cls: 'inside' }), now = h('span', { cls: 'now' }), stills = h('div', { cls: 'stills' }), strip = h('div', { cls: 'strip' }, stills, inside, now, left, right), says = h('p', { cls: 'center' });
  let playing = false, wanted = null;
  const draw = () => {
    const a = span.from / long * 100, b = span.to / long * 100;
    left.style.left = inside.style.left = `${a}%`; right.style.left = `${b}%`; inside.style.width = `${b - a}%`;
    [[left, span.from], [right, span.to]].forEach(([x, t]) => { x.setAttribute('aria-valuenow', t.toFixed(1)); x.setAttribute('aria-valuetext', clock(t)); x.setAttribute('aria-valuemax', long.toFixed(1)); });
    says.textContent = `${clock(span.from)} to ${clock(span.to)}. The clip is ${(span.to - span.from).toFixed(1)} seconds.`;
  };
  // One jump at a time: a phone can't keep up with a finger otherwise.
  const seek = t => { wanted = t; if (!view.seeking) { view.currentTime = wanted; wanted = null; } };
  view.onseeked = () => { if (wanted !== null) seek(wanted); };
  const set = (side, t) => { if (side === 'from') span.from = clamp(t, 0, span.to - least); else span.to = clamp(t, span.from + least, long); draw(); seek(side === 'from' ? span.from : Math.max(0, span.to - .05)); };
  for (const [x, side] of [[left, 'from'], [right, 'to']]) {
    x.onpointerdown = e => {
      e.preventDefault(); x.setPointerCapture(e.pointerId); stop();
      const R = strip.getBoundingClientRect(), off = e.clientX - (R.left + span[side] / long * R.width);
      x.onpointermove = v => set(side, (v.clientX - off - R.left) / R.width * long);
      x.onpointerup = x.onpointercancel = () => { x.onpointermove = null; };
    };
    x.onkeydown = e => { const by = { ArrowLeft: -.1, ArrowRight: .1 }[e.key]; if (by) { e.preventDefault(); stop(); set(side, span[side] + by); } };
  }
  stills.onpointerdown = inside.onpointerdown = e => { const R = strip.getBoundingClientRect(); stop(); seek(clamp((e.clientX - R.left) / R.width, 0, 1) * long); };
  const tool = (ic, label, act) => h('button', { cls: 'tool', onclick: act }, icon(ic), h('span', {}, label));
  const play = tool('play', 'Play clip', () => { if (playing) { stop(); return; } if (view.currentTime < span.from || view.currentTime > span.to - .1) view.currentTime = span.from; playing = true; face(); view.play().catch(() => stop()); });
  const face = () => { play.replaceChildren(icon(playing ? 'pause' : 'play'), h('span', {}, playing ? 'Pause' : 'Play clip')); };
  const stop = () => { playing = false; view.pause(); face(); };
  let frame = 0;
  const tick = () => { now.style.left = `${clamp(view.currentTime / long, 0, 1) * 100}%`; if (playing && view.currentTime >= span.to) { stop(); view.currentTime = span.from; } frame = requestAnimationFrame(tick); };
  view.onended = stop;
  view.onclick = () => play.click();
  bar.replaceChildren(h('div', { cls: 'tools' }, play, tool('skip-back', 'Start here', () => set('from', view.currentTime)), tool('skip-forward', 'End here', () => set('to', view.currentTime))));
  el.append(h('div', { cls: 'screen' }, view), strip, says);
  draw(); tick();
  view.currentTime = Math.min(span.from + .01, long);

  // Small pictures along the strip. Nice to have, so any trouble is ignored.
  let ended = false;
  (async () => {
    const v = h('video', { muted: true, playsInline: true, preload: 'auto' }), wide = Math.max(4, Math.min(10, Math.round(strip.clientWidth / (52 * view.videoWidth / view.videoHeight))));
    v.src = url; v.load();
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = no; setTimeout(no, 8000); });
    for (let i = 0; i < wide && !ended; i++) {
      await new Promise((ok, no) => { v.onseeked = ok; setTimeout(no, 4000); v.currentTime = long * (i + .5) / wide; });
      const c = images.canvas(104 * v.videoWidth / v.videoHeight, 104);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      stills.append(c);
    }
    v.removeAttribute('src'); v.load();
  })().catch(() => {});
  return { collect: () => { stop(); return { from: span.from, to: span.to >= long - .02 ? long : span.to }; }, close: () => { ended = true; cancelAnimationFrame(frame); gone(); } };
}
