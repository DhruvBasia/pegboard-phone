// Form Kit: keeps what each form asks for, and makes every file to match.
// Used by the phone app and the Windows app. `host` does what differs: storing forms, choosing files, building PDFs and saving.
import { h, icon, sheet, choices, sortable, size, toast, explain, plural } from './ui.js';
import { KINDS, EXAMPLES, fromExample, readRules, blank, newId, pixels, describe, check, problemWith } from './formrules.js';
import { make, facts, whiten, inkBox, lay } from './formpicture.js';
import * as images from './images.js';
import { crop } from './crop.js';
import { pad } from './pad.js';
import { wrap } from './files.js';

let forms = null;
const panel = (title, build) => sheet(title, build, { cls: 'g-form kit' });
const held = new Map(); // what's been added, by the id of the thing asked for. Kept only while the app is open.
export const holding = () => [...held.values()].some(s => s.files.length);
const slotOf = r => { if (!held.has(r.id)) held.set(r.id, { files: [], piece: null, out: null, wrong: [], problem: '', busy: '', url: '', turn: 0 }); return held.get(r.id); };
function empty(r) { const s = slotOf(r); s.turn++; if (s.url) URL.revokeObjectURL(s.url); held.delete(r.id); }
const ready = r => { const s = held.get(r.id); return Boolean(s?.out && !s.wrong.length && !s.busy); };

const field = (label, value, set, { number, placeholder, hint, half } = {}) => {
  const input = h('input', { type: 'text', inputmode: number ? 'decimal' : 'text', autocomplete: 'off', placeholder });
  input.value = value || '';
  input.oninput = () => set(number ? Number(input.value.trim()) || 0 : input.value);
  return h('label', { cls: `field${half ? ' half' : ''}` }, h('span', {}, label), input, hint && h('small', {}, hint));
};

// ------------------------------------------------------------ all forms

export async function formList(host, frame) {
  forms ??= await host.load();
  const keep = form => { forms.unshift(form); host.save(forms); host.go(form.id); };
  const box = h('textarea', { rows: 6, placeholder: 'Photo: 200 x 230 pixels, 20 KB to 50 KB\nSignature: 140 x 60 pixels, 10 KB to 20 KB' }), problem = h('p', { cls: 'bad', role: 'alert' });
  const read = h('button', { cls: 'go big', onclick: () => {
    problem.textContent = '';
    if (!box.value.trim()) { problem.textContent = 'Paste the form’s instructions first, or start from an example.'; box.focus(); return; }
    const items = readRules(box.value);
    if (!items.length) { problem.textContent = 'No sizes found in that text. Copy the part that gives the KB limits or pixels, or set it up by hand.'; return; }
    keep({ id: newId(), name: 'New form', from: `Found ${plural(items.length, 'file')} in the text you pasted. Check each one against the form.`, items });
  } }, 'Read the rules');
  frame({ title: 'Form Kit', back: '', main: [
    h('p', { cls: 'about' }, 'Get your photo, signature and documents to the exact size a form asks for, and use the same rules again next time.'),
    forms.length ? h('section', { cls: 'stack' }, h('h2', {}, 'Your forms'), h('ul', { cls: 'files forms' }, forms.map(f => h('li', {},
      h('button', { cls: 'formrow', onclick: () => host.go(f.id) }, h('span', { cls: 'txt' }, h('span', { cls: 'fname' }, f.name), h('span', { cls: 'hint' }, f.items.map(r => r.name).join(', ') || 'Nothing in it yet')), icon('chevron-right')))))) : null,
    h('section', { cls: 'stack' }, h('label', { cls: 'field' }, h('span', { cls: 'headline' }, forms.length ? 'Add another form' : 'What does the form ask for?'), h('small', {}, 'Copy its photo and signature instructions and paste them here.'), box), problem, read),
    h('section', { cls: 'stack' }, h('h2', {}, 'Or start from an example'), h('div', { cls: 'choices starts' }, EXAMPLES.map(e => h('button', { onclick: () => keep(fromExample(e)) }, e.name)),
      h('button', { onclick: () => keep({ id: newId(), name: 'New form', from: 'Use the pencil on each one to type the size your form asks for.', items: [blank('photo'), blank('signature')] }) }, 'Set it up by hand'))),
  ] });
}

// ------------------------------------------------------------ one form

export async function formPage(host, frame, id) {
  forms ??= await host.load();
  const form = forms.find(f => f.id === id);
  if (!form) { host.go(''); return; }
  const save = () => host.save(forms), list = h('ul', { cls: 'asks' }), says = h('p', { cls: 'bad', role: 'alert' }), go = h('button', { cls: 'go big' });
  const cards = new Map();

  function draw() {
    list.replaceChildren(...form.items.map(r => { const c = h('li', { cls: 'ask' }); c.take = files => host.take(files).then(l => added(r, l, held.get(r.id)?.files.length > 0)); cards.set(r.id, c); fill(r); return c; }));
    bar();
  }
  function bar() {
    const done = form.items.filter(ready).length, busy = form.items.some(r => held.get(r.id)?.busy);
    go.disabled = !done || busy;
    go.textContent = busy ? 'Getting them ready' : !done ? 'Add your files first' : done === form.items.length ? (done === 1 ? 'Save the file' : `Save all ${done} files`) : `Save ${done} of ${form.items.length} files`;
  }

  // ---- one thing the form asks for

  function fill(r) {
    const s = slotOf(r), c = cards.get(r.id), paper = r.kind === 'document';
    if (!c) return;
    const act = (text, fn, cls = '') => h('button', { cls, onclick: fn }, text);
    const buttons = s.busy ? [] : !s.files.length ? [act(paper ? (r.type === 'pdf' ? 'Add PDF or photos' : 'Add a photo') : r.kind === 'photo' ? 'Add a photo' : `Photo of the ${r.kind === 'writing' ? 'page' : r.kind === 'thumb' ? 'print' : 'signature'}`, () => choose(r), 'go'),
      r.kind === 'signature' && act('Draw it', () => sketch(r))] : [
      !paper || r.type !== 'pdf' ? !s.drawn && act('Adjust', () => adjust(r)) : act('Add more', () => choose(r, true)),
      paper && s.files.length > 1 && act('Order', () => order(r)), act(paper && r.type === 'pdf' ? 'Remove' : 'Change', () => { if (paper && r.type === 'pdf') { empty(r); fill(r); bar(); } else if (s.drawn) sketch(r); else choose(r); })];
    const state = s.busy ? h('p', { cls: 'hint working', role: 'status' }, s.busy) : s.problem ? h('p', { cls: 'bad' }, s.problem) : s.wrong.length ? h('p', { cls: 'bad' }, `This doesn’t fit yet. ${s.wrong.join(' ')}`)
      : s.out ? h('p', { cls: 'fits' }, icon('check'), h('span', {}, `Fits: ${[s.out.w && `${s.out.w} × ${s.out.h} pixels`, s.out.pages && plural(s.out.pages, 'page'), size(s.out.bytes)].filter(Boolean).join(', ')}`)) : null;
    c.classList.toggle('done', ready(r));
    c.replaceChildren(h('div', { cls: 'askhead' }, h('span', { cls: 'pic' }, s.url ? h('img', { src: s.url, alt: '' }) : icon(KINDS[r.kind].icon)),
      h('div', { cls: 'txt' }, h('h2', {}, r.name), h('p', { cls: 'hint' }, describe(r))),
      h('button', { cls: 'round', 'aria-label': `Change the rules for ${r.name}`, onclick: () => rule(r) }, icon('pencil'))),
    ...[state, s.out?.note && !s.busy && h('p', { cls: 'hint' }, s.out.note), buttons.filter(Boolean).length ? h('div', { cls: 'row askacts' }, buttons.filter(Boolean)) : null].filter(Boolean));
  }

  /** Makes the file again whenever its picture or its rule changes. */
  async function remake(r) {
    const s = slotOf(r), mine = ++s.turn;
    s.problem = ''; s.wrong = []; s.out = null; s.busy = 'Making it fit';
    fill(r); bar();
    try {
      let out;
      if (r.type === 'pdf') {
        out = await host.document(r, s.files, text => { if (mine === s.turn) { s.busy = text; fill(r); } });
        Object.assign(out, { bytes: out.blob.size, type: 'pdf' });
      } else {
        const photo = await images.open({ file: s.piece, name: r.name });
        try {
          const c = images.draw(photo.img, [0, 0, photo.w, photo.h], photo.w, photo.h, '#fff');
          try { out = await make(r, c); } finally { images.letGo(c); }
        } finally { photo.close(); }
        Object.assign(out, await facts(out.blob)); // read back from the finished file
      }
      if (mine !== s.turn) return;
      s.out = out;
      s.wrong = check(r, out);
      if (s.url) URL.revokeObjectURL(s.url);
      s.url = r.type === 'pdf' ? await host.face(out) : URL.createObjectURL(out.blob);
    } catch (e) { if (mine !== s.turn) return; s.problem = explain(e); }
    s.busy = '';
    fill(r); bar();
  }

  const choose = (r, more) => host.choose(r.type === 'pdf' ? ['pdf', 'image'] : ['image'], r.type === 'pdf').then(got => added(r, got, more)); // straight from the tap, or a phone won't open its chooser
  function added(r, got, more) {
    const paper = r.type === 'pdf';
    const good = got.filter(f => f.kind === 'image' || (paper && f.kind === 'pdf'));
    if (got.length > good.length) toast(paper ? 'Only PDFs and photos can go in a document.' : 'That isn’t a photo.');
    if (!good.length) return;
    if (!paper) { adjust(r, good[0]); return; }
    const s = slotOf(r);
    s.files = more ? [...s.files, ...good] : good;
    remake(r);
  }

  function sketch(r) {
    panel('Your signature', pad).then(async m => {
      if (!m) return;
      const s = slotOf(r);
      s.drawn = true; s.files = [wrap(new File([m.blob], 'signature.png', { type: 'image/png' }))]; s.piece = m.blob;
      remake(r);
    });
  }

  /** Choosing the part to use. Writing starts at the ink, and its paper is made white. */
  async function adjust(r, item = slotOf(r).files[0]) {
    const s = slotOf(r), written = !['photo', 'document'].includes(r.kind), want = pixels(r);
    const clean = { on: item === s.files[0] ? s.clean ?? written : written };
    let bench = null, timer = 0, gone = false;
    const answer = await panel(r.name, close => {
      const el = h('div', { cls: 'bench' }, h('p', { cls: 'hint center' }, 'Opening')), bar2 = h('div', {}), look = h('img', { alt: 'How it will look' }), use = h('button', { cls: 'go big', disabled: true }, 'Use this');
      const show = () => { clearTimeout(timer); if (written) timer = setTimeout(() => {
        if (gone) return;
        const c = bench.piece(1000);
        if (clean.on) whiten(c, r.kind === 'thumb');
        const page = lay(r, c);
        look.src = page.toDataURL('image/jpeg', .9);
        images.letGo(c); images.letGo(page);
      }, 60); };
      const stage = h('div', {});
      crop({ el: stage, bar: bar2, item, shape: r.kind === 'photo' && want ? want[0] / want[1] : r.kind === 'photo' ? 35 / 45 : 'free', start: written ? inkBox : null, oval: r.kind === 'photo', changed: show })
        .then(b => { bench = b; if (gone) { b.close(); return; } el.replaceChildren(stage); use.disabled = false; show(); }).catch(e => el.replaceChildren(h('p', { cls: 'bad' }, explain(e))));
      use.onclick = async () => {
        use.disabled = true;
        try {
          const c = bench.piece(want && r.kind === 'photo' ? Math.min(2400, Math.max(...want) * 2) : 1800);
          if (clean.on && written) whiten(c, r.kind === 'thumb');
          const blob = await images.encode(c, written ? 'image/png' : 'image/jpeg', .96);
          images.letGo(c);
          close(blob);
        } catch (e) { toast(explain(e)); use.disabled = false; }
      };
      return h('div', { cls: `stack fitting${written ? ' written' : ''}` }, h('p', { cls: 'hint' }, r.kind === 'photo' ? 'Put the face in the oval. Most forms want a plain, light background.' : r.kind === 'document' ? 'Keep just the page.' : 'Frame just the ink. A photo of dark ink on plain white paper works best.'), el, bar2,
        written && h('label', { cls: 'check' }, h('input', { type: 'checkbox', checked: clean.on, onchange: e => { clean.on = e.target.checked; show(); } }), h('span', {}, 'Make the paper plain white')),
        written && h('div', { cls: 'preview look' }, look), use);
    });
    gone = true;
    bench?.close();
    if (!answer) return;
    Object.assign(s, { drawn: false, clean: clean.on, files: [item], piece: answer });
    remake(r);
  }

  function order(r) {
    const s = slotOf(r), was = s.files.map(f => f.id).join();
    let stop = () => {};
    panel('Order of the pages', close => {
      const box = h('div', { cls: 'stack' });
      const show = () => {
        stop();
        const ul = h('ul', { cls: 'files' }, s.files.map((f, i) => h('li', { 'data-item': '' }, h('span', { cls: 'txt pad-left' }, h('span', { cls: 'fname' }, f.name)),
          h('button', { cls: 'grip', 'data-grip': '', 'aria-label': `Move ${f.name}. Use the arrow keys.`, onkeydown: e => { const to = i + ({ ArrowUp: -1, ArrowDown: 1 }[e.key] || 0); if (to === i || to < 0 || to >= s.files.length) return; e.preventDefault(); s.files.splice(to, 0, ...s.files.splice(i, 1)); show(); box.querySelectorAll('.grip')[to].focus(); } }, icon('grip-vertical')),
          s.files.length > 1 && h('button', { cls: 'round', 'aria-label': `Remove ${f.name}`, onclick: () => { s.files.splice(i, 1); show(); } }, icon('x')))));
        box.replaceChildren(ul, h('button', { cls: 'go big', onclick: () => close() }, 'Done'));
        stop = sortable(ul, (from, to) => { s.files.splice(to, 0, ...s.files.splice(from, 1)); show(); });
      };
      show();
      return box;
    }).then(() => { stop(); if (s.files.map(f => f.id).join() !== was) remake(r); });
  }

  // ---- its rules

  function rule(r, fresh) {
    const v = { ...r }, paper = r.kind === 'document';
    panel(fresh ? 'What does the form ask for?' : `Rules for ${r.name}`, close => {
      const rows = h('div', { cls: 'options' }), wrong = h('p', { cls: 'bad', role: 'alert' });
      const show = () => rows.replaceChildren(...[
        field('Name', v.name, x => { v.name = x; }, { hint: 'The finished file gets this name.' }),
        h('fieldset', { cls: 'field' }, h('legend', {}, 'File type'), choices('type', paper ? [['pdf', 'PDF'], ['jpg', 'JPG']] : [['jpg', 'JPG'], ['png', 'PNG']], v.type, x => { v.type = x; show(); })),
        field('Smallest KB', v.min, x => { v.min = x; }, { number: true, half: true, placeholder: 'No limit' }), field('Largest KB', v.max, x => { v.max = x; }, { number: true, half: true, placeholder: 'No limit' }),
        v.type === 'pdf' && h('label', { cls: 'check' }, h('input', { type: 'checkbox', checked: v.each, onchange: e => { v.each = e.target.checked; } }), h('span', {}, 'The largest size is for each page')),
        v.type !== 'pdf' && h('fieldset', { cls: 'field' }, h('legend', {}, 'Width and height'), choices('size', [['px', 'Pixels'], ['cm', 'Centimetres'], ['range', 'A range'], ['any', 'Not given']], v.size, x => { if (x === 'px' && v.size === 'cm' && pixels(v)[0]) [v.w, v.h] = pixels(v); else if (x !== v.size && x !== 'any') { v.w = 0; v.h = 0; } v.size = x; show(); })),
        v.type !== 'pdf' && ['px', 'cm'].includes(v.size) && [field(v.size === 'px' ? 'Width in pixels' : 'Width in cm', v.w, x => { v.w = v.size === 'px' ? Math.round(x) : x; }, { number: true, half: true }), field(v.size === 'px' ? 'Height in pixels' : 'Height in cm', v.h, x => { v.h = v.size === 'px' ? Math.round(x) : x; }, { number: true, half: true })],
        v.type !== 'pdf' && v.size === 'cm' && field('DPI', v.dpi, x => { v.dpi = Math.round(x) || 200; }, { number: true, hint: 'Leave it at 200 unless the form says otherwise.' }),
        v.type !== 'pdf' && v.size === 'range' && [field('Smallest side, pixels', v.lo, x => { v.lo = Math.round(x); }, { number: true, half: true }), field('Largest side, pixels', v.hi, x => { v.hi = Math.round(x); }, { number: true, half: true })],
      ].flat().filter(Boolean));
      show();
      return h('form', { cls: 'stack', onsubmit: e => { e.preventDefault(); const p = problemWith(v); if (p) { wrong.textContent = p; return; } close('keep'); } }, rows, wrong, h('button', { cls: 'go big' }, fresh ? 'Add it' : 'Save the rules'),
        !fresh && h('button', { type: 'button', cls: 'quiet', onclick: () => close('drop') }, `Remove ${r.name} from this form`));
    }).then(a => {
      if (a === 'drop') { empty(r); form.items.splice(form.items.indexOf(r), 1); save(); draw(); }
      if (a !== 'keep') return;
      const kindChanged = v.type !== r.type;
      Object.assign(r, v, { name: v.name.trim() });
      if (fresh) form.items.push(r);
      if (kindChanged && !fresh && paper) empty(r); // photos and PDFs are added differently
      save(); draw();
      if (slotOf(r).files.length) remake(r);
    });
  }
  const add = () => panel('Add to this form', close => h('div', { cls: 'stack' }, Object.entries(KINDS).map(([k, about]) => h('button', { cls: 'kept', onclick: () => close(k) }, icon(about.icon), about.name)))).then(k => { if (k) rule(blank(k), true); });

  const more = () => panel(form.name, close => {
    let name = form.name;
    return h('form', { cls: 'stack', onsubmit: e => { e.preventDefault(); if (name.trim()) { form.name = name.trim(); save(); } close('named'); } }, field('Name of this form', name, x => { name = x; }), h('button', { cls: 'go big' }, 'Save the name'),
      h('button', { type: 'button', cls: 'quiet', onclick: () => close('gone') }, 'Delete this form'));
  }).then(a => {
    if (a === 'named') formPage(host, frame, id);
    if (a === 'gone') panel(`Delete ${form.name}?`, close => h('div', { cls: 'stack' }, h('p', {}, 'Its rules will be removed. Files you’ve saved stay where they are.'), h('button', { cls: 'go big', onclick: () => close(true) }, 'Delete it'), h('button', { cls: 'big', onclick: () => close() }, 'Keep it')))
      .then(yes => { if (yes) { form.items.forEach(empty); forms.splice(forms.indexOf(form), 1); save(); host.go(''); } });
  });

  go.onclick = async () => {
    says.textContent = '';
    go.disabled = true;
    const label = go.textContent;
    go.textContent = 'Saving';
    try {
      const made = form.items.filter(ready).map(r => { const o = slotOf(r).out; return { name: `${r.name.replace(/[\s\\/:*?"<>|]+/g, ' ').trim() || 'File'}.${r.type}`, blob: o.blob, w: o.w, h: o.h, note: `Fits: ${describe(r)}` }; });
      await host.deliver(form, made);
    } catch (e) { says.textContent = explain(e); }
    go.textContent = label;
    bar();
  };

  frame({ title: form.name, back: 'form-kit', more, main: [form.from && h('p', { cls: 'about' }, form.from), form.name === 'New form' && h('button', { cls: 'naming', onclick: more }, icon('pencil'), 'Name this form'), list, h('button', { onclick: add }, icon('plus'), 'Add something else')].filter(Boolean), bar: [says, go] });
  draw();
}
