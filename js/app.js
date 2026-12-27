import { h, icon, size, clock, toast, sheet, choices, sortable, explain, plural } from './ui.js';
import { TOOLS, GROUPS } from './tools.js';
import { wrap, choose, canShare, share, download, uniqueNames, takeShared, IOS } from './files.js';
import * as pdfs from './pdfs.js';
import * as images from './images.js';
import * as stages from './stages.js';
import { still } from './video.js';
import { formList, formPage, holding } from './formkit.js';
import { document as makeDocument, face } from './pdfmore.js';

const VERSION = '1.2';
const app = document.getElementById('app');
const files = {}, values = {}; // kept for each tool, so going back doesn't lose anything
let waiting = []; // files picked first, before a tool
let fresh = null; // a newer version of the app, downloaded and waiting
let leave = () => {};

/** Thrown into work that's still going when its screen is left, so it stops. */
class Gone extends Error { name = 'Gone'; }
const FACE = { pdf: 'file-text', image: 'file-image', video: 'film' };

const drop = item => { item.gone = true; pdfs.close(item); };
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// ------------------------------------------------------------ home

let install = null; // Android's own install question, when it offers one
addEventListener('beforeinstallprompt', e => { e.preventDefault(); install = e; if (!location.hash.replace(/^#\/?/, '')) route(); });
const dismissed = () => { try { return localStorage.getItem('no-install'); } catch { return '1'; } };

function installCard() {
  if (standalone || dismissed() || waiting.length || !(install || IOS)) return null;
  const card = h('section', { cls: 'install' }, h('img', { src: 'icons/icon.svg', alt: '' }),
    h('div', {}, h('strong', {}, 'Add Pegboard to your phone'), h('p', {}, 'It works without internet too.')),
    h('button', { cls: 'go', onclick: async () => { if (install) { install.prompt(); await install.userChoice; install = null; card.remove(); } else showInstall(); } }, install ? 'Install' : 'Show me'),
    h('button', { cls: 'round', 'aria-label': 'Not now', onclick: () => { try { localStorage.setItem('no-install', '1'); } catch { /* fine */ } card.remove(); } }, icon('x')));
  return card;
}

const showInstall = () => sheet('Add it to your phone', () => IOS
  ? h('ol', { cls: 'steps' }, h('li', {}, 'Open this page in Safari.'), h('li', {}, 'Tap the Share button ', icon('share'), '.'), h('li', {}, 'Choose “Add to Home Screen”, then “Add”.'))
  : h('ol', { cls: 'steps' }, h('li', {}, 'Open this page in Chrome.'), h('li', {}, 'Open the menu ', icon('ellipsis-vertical'), '.'), h('li', {}, 'Choose “Add to Home screen” or “Install app”.')));

function showMenu() {
  sheet('Pegboard', close => h('div', { cls: 'stack' },
    h('fieldset', { cls: 'field' }, h('legend', {}, 'Look'), choices('look', [['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']], window.chosenTheme(), v => window.setTheme(v === 'auto' ? null : v))),
    h('p', {}, 'Everything happens on this phone. Your files are never uploaded, and this page isn’t able to send them anywhere.'),
    h('p', { cls: 'hint' }, 'Finished files stay only where you save them. Closing Pegboard clears anything you haven’t saved.'),
    !standalone && h('button', { onclick: () => { close(); showInstall(); } }, icon('smartphone'), 'Add it to your phone'),
    h('a', { cls: 'button', href: 'https://github.com/DhruvBasia/pegboard-app', target: '_blank', rel: 'noopener' }, icon('monitor'), 'Get Pegboard for Windows'),
    h('p', { cls: 'credit' }, 'Made by ', h('a', { href: 'https://github.com/DhruvBasia', target: '_blank', rel: 'noopener' }, 'Dhruv Basia')),
    h('p', { cls: 'hint' }, `Version ${VERSION}. `, h('a', { href: 'licences.txt', target: '_blank' }, 'Licences'))));
}

function home() {
  document.title = 'Pegboard';
  const fits = t => !waiting.length || waiting.every(f => t.accepts.includes(f.kind)) && (t.multi || waiting.length === 1);
  const shown = TOOLS.filter(fits);
  app.className = 'home';
  app.replaceChildren(
    h('header', { cls: 'top' }, h('span', { cls: 'brand' }, h('img', { src: 'icons/icon.svg', alt: '' }), 'Pegboard'), h('button', { cls: 'round', 'aria-label': 'Menu', onclick: showMenu }, icon('ellipsis'))),
    h('main', {},
      waiting.length ? h('section', { cls: 'waiting' }, h('h1', {}, shown.length ? `What should happen to ${waiting.length === 1 ? 'this file' : `these ${waiting.length} files`}?` : 'No tool takes this mix of files'),
        h('p', { cls: 'hint' }, waiting.slice(0, 3).map(f => f.name).join(', ') + (waiting.length > 3 ? ` and ${waiting.length - 3} more` : '')),
        h('button', { onclick: () => { waiting.forEach(drop); waiting = []; home(); } }, 'Clear')) : installCard(),
      GROUPS.map(([id, title]) => {
        const list = shown.filter(t => t.group === id);
        return list.length && h('section', { cls: `g-${id}` }, h('h2', {}, title), h('ul', { cls: 'tiles' }, list.map(t => {
          const lead = !waiting.length && ['form-kit', 'sign', 'photos-to-pdf', 'compress', 'trim'].includes(t.id);
          return h('li', { cls: lead ? 'lead' : '' }, h('a', { href: `#/${t.id}` }, h('span', { cls: 'chip' }, icon(t.icon)), h('span', { cls: 'txt' }, h('strong', {}, lead ? t.name : t.short || t.name), lead && h('span', {}, t.brief))));
        })));
      }),
      h('p', { cls: 'promise' }, icon('lock'), 'Your files stay on this phone. Nothing is uploaded.')));
}

// ------------------------------------------------------------ one tool

function form(tool, v, changed) {
  const rows = (tool.options || []).map(o => {
    if (!(o.key in v)) v[o.key] = o.value;
    const set = x => { v[o.key] = x; show(); changed(o.key); };
    if (o.type === 'choice') return [o, h('fieldset', { cls: 'field' }, h('legend', {}, o.label), choices(`${tool.id}-${o.key}`, o.list, v[o.key], set))];
    const input = o.type === 'area' ? h('textarea', { rows: 3 }) : h('input', { type: 'text', inputmode: o.type === 'number' ? 'decimal' : 'text', autocomplete: 'off', ...(o.type === 'secret' ? { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' } : {}) });
    input.value = v[o.key];
    input.dataset.key = o.key;
    if (o.placeholder) input.placeholder = o.placeholder;
    input.oninput = () => set(input.value);
    return [o, h('label', { cls: `field${o.half ? ' half' : ''}` }, h('span', {}, o.label), input, o.hint && h('small', {}, o.hint))];
  });
  const meets = w => !w || w.slice(1).includes(v[w[0]]);
  const show = () => rows.forEach(([o, row]) => { row.hidden = !(meets(o.when) && meets(o.also)); });
  show();
  return h('div', { cls: 'options' }, rows.map(r => r[1]));
}

const NOUN = { pdf: 'PDF', image: 'photo', video: 'video' };
const nounFor = tool => tool.accepts.length > 1 ? 'files' : tool.multi ? `${NOUN[tool.accepts[0]]}s` : `a ${NOUN[tool.accepts[0]]}`;

function toolScreen(tool) {
  document.title = `${tool.name} | Pegboard`;
  const mine = files[tool.id] ??= [], v = values[tool.id] ??= {};
  const list = h('div', { cls: 'listing' }), stage = h('div', { cls: 'stage' }), extra = h('div', { cls: 'extra' }), problem = h('p', { cls: 'bad', role: 'alert' });
  const go = h('button', { cls: 'go big' }, tool.action), bar = h('div', { cls: 'bar' }, extra, problem, go), about = h('p', { cls: 'about' }, tool.desc);
  let bench = null, benchFor, stopSort = () => {}, left = false;
  const options = form(tool, v, key => { problem.textContent = ''; bench?.option?.(key); });

  function add(fresh) {
    const good = fresh.filter(f => tool.accepts.includes(f.kind)), bad = fresh.length - good.length;
    if (bad) toast(`${bad === 1 ? 'One file isn’t' : `${bad} files aren’t`} a ${tool.accepts.map(k => NOUN[k]).join(' or ')}.`);
    if (!good.length) return;
    if (!tool.multi) { mine.splice(0).forEach(drop); mine.push(good[0]); good.slice(1).forEach(drop); if (good.length > 1) toast(`This tool takes one at a time, so only ${good[0].name} was added.`); } else mine.push(...good);
    problem.textContent = '';
    draw();
  }
  // Straight from the tap, or the phone won't open its chooser.
  const ask = () => choose(tool.accepts, Boolean(tool.multi)).then(l => { if (!left) add(l.map(wrap)); });

  function row(item, i) {
    const pic = h('span', { cls: 'pic' }, icon(FACE[item.kind])), info = h('span', { cls: 'hint' }, size(item.file.size));
    const put = u => { if (u && !item.gone) pic.replaceChildren(h('img', { src: u, alt: '' })); };
    if (item.thumb) put(item.thumb); else {
      (item.kind === 'video' ? still(item) : item.kind === 'image' ? images.thumb(item) : pdfs.thumb(item, 0).then(u => { item.count = item.pages; return u; }))
        .then(u => { if (item.kind !== 'pdf') item.thumb = u; put(u); tell(); })
        .catch(e => { item.problem = explain(e); tell(); });
    }
    const tell = () => {
      info.textContent = item.problem || [size(item.file.size), item.pages && plural(item.pages, 'page'), item.long && clock(item.long), item.w && `${item.w} × ${item.h}`].filter(Boolean).join(', ');
      info.className = item.problem ? 'bad' : 'hint';
    };
    tell();
    return h('li', { 'data-item': '' }, pic, h('span', { cls: 'txt' }, h('span', { cls: 'fname' }, item.name), info),
      tool.order && mine.length > 1 && h('button', { cls: 'grip', 'data-grip': '', 'aria-label': `Move ${item.name}. Use the arrow keys.`, onkeydown: e => {
        const to = i + ({ ArrowUp: -1, ArrowDown: 1 }[e.key] || 0);
        if (to === i || to < 0 || to >= mine.length) return;
        e.preventDefault(); mine.splice(to, 0, ...mine.splice(i, 1)); draw(); list.querySelectorAll('.grip')[to].focus();
      } }, icon('grip-vertical')),
      !tool.multi ? h('button', { cls: 'change', onclick: ask }, 'Change') : h('button', { cls: 'round', 'aria-label': `Remove ${item.name}`, onclick: () => { mine.splice(mine.indexOf(item), 1); drop(item); draw(); } }, icon('x')));
  }

  function draw() {
    stopSort();
    const any = mine.length > 0;
    about.hidden = any && tool.accepts.length > 0;
    if (tool.accepts.length) {
      if (!any) list.replaceChildren(h('button', { cls: 'pick', onclick: ask }, h('span', { cls: 'chip' }, icon('plus')), h('strong', {}, `Choose ${nounFor(tool)}`)));
      else {
        const ul = h('ul', { cls: 'files' }, mine.map(row));
        list.replaceChildren(...[ul, tool.multi && h('button', { onclick: ask }, icon('plus'), 'Add more')].filter(Boolean));
        if (tool.order) stopSort = sortable(ul, (from, to) => { mine.splice(to, 0, ...mine.splice(from, 1)); draw(); });
      }
    }
    options.hidden = !any && tool.accepts.length > 0;
    const short = tool.accepts.length && mine.length < (tool.least || 1);
    bar.hidden = Boolean(!any && tool.accepts.length);
    go.disabled = Boolean(short);
    go.textContent = any && short ? `Add at least ${tool.least}` : tool.action;
    if (tool.stage && benchFor !== (mine[0] || null)) openBench();
  }

  async function openBench() {
    const item = benchFor = mine[0] || null;
    bench?.close?.();
    bench = null;
    extra.replaceChildren();
    stage.replaceChildren();
    if (tool.accepts.length && !item) return;
    go.disabled = true;
    const el = h('div', { cls: 'bench' }), wait = h('p', { cls: 'hint center' }, 'Opening');
    stage.append(tool.accepts.length ? wait : '', el);
    try {
      const made = await stages[tool.stage]({ el, bar: extra, item, values: v });
      if (left || benchFor !== item) { made.close?.(); return; }
      bench = made;
      go.disabled = false;
    } catch (e) { el.replaceChildren(h('p', { cls: 'bad' }, explain(e))); } finally { wait.remove(); }
  }

  go.onclick = async () => {
    problem.textContent = '';
    if (document.activeElement?.matches('input, textarea')) document.activeElement.blur(); // puts the keyboard away
    const fill = h('span', { cls: 'fill' }), says = h('span', { cls: 'says' }, 'Working');
    go.replaceChildren(fill, says);
    go.classList.add('busy');
    main.inert = extra.inert = true;
    go.disabled = true;
    let awake = null;
    try {
      awake = await navigator.wakeLock?.request('screen').catch(() => null);
      const parts = bench?.collect?.() || {};
      const made = await tool.run(mine, v, (part, text) => { if (left) throw new Gone(); fill.style.transform = `scaleX(${Math.max(.04, part)})`; says.textContent = text; }, parts);
      uniqueNames(made);
      if (left) throw new Gone();
      showResult(tool, made);
    } catch (e) { if (left) toast('Stopped, because you left that tool. Run it again when you’re ready.'); else problem.textContent = explain(e); } finally {
      awake?.release?.().catch(() => {});
      go.classList.remove('busy');
      main.inert = extra.inert = false;
      go.disabled = false;
      go.textContent = tool.action;
    }
  };

  app.className = `tool g-${tool.group}`;
  const main = h('main', {}, about, list, stage, options);
  app.replaceChildren(h('header', { cls: 'top' }, h('a', { cls: 'round', href: '#/', 'aria-label': 'All tools' }, icon('arrow-left')), h('h1', {}, tool.name)), main, bar);
  leave = () => { left = true; stopSort(); bench?.close?.(); };
  const take = waiting;
  waiting = [];
  if (take.length) add(take); else draw();
}

// ------------------------------------------------------------ online forms

const formHost = {
  load: () => { try { return JSON.parse(localStorage.getItem('forms')) || []; } catch { return []; } },
  save: forms => { try { localStorage.setItem('forms', JSON.stringify(forms)); } catch { toast('This phone won’t let Pegboard remember forms. Private browsing can cause that.'); } },
  go: id => { location.hash = id ? `#/form-kit/${id}` : '#/form-kit'; },
  choose: (kinds, several) => choose(kinds, several).then(l => l.map(wrap)),
  take: async files => [...files].map(wrap),
  document: makeDocument, face: out => face(out.blob),
  deliver: (form, made) => { uniqueNames(made); made.zip = `${form.name.replace(/[\s\\/:*?"<>|]+/g, ' ').trim() || 'Form'}.zip`; showResult(TOOLS.find(t => t.id === 'form-kit'), made); },
};

function formScreens(id) {
  let here = true;
  leave = () => { here = false; };
  const frame = ({ title, back, more, main, bar }) => {
    if (!here) return;
    document.title = `${title} | Pegboard`;
    app.className = 'tool g-form';
    app.replaceChildren(h('header', { cls: 'top' }, h('a', { cls: 'round', href: `#/${back}`, 'aria-label': back ? 'All forms' : 'All tools' }, icon('arrow-left')), h('h1', {}, title), more && h('button', { cls: 'round last', 'aria-label': 'Rename or delete this form', onclick: more }, icon('ellipsis'))),
      h('main', {}, main), bar ? h('div', { cls: 'bar' }, bar) : '');
  };
  return id ? formPage(formHost, frame, id) : formList(formHost, frame);
}

// ------------------------------------------------------------ what came out

function showResult(tool, made) {
  const urls = [], saved = { yes: false };
  const total = made.reduce((n, m) => n + m.blob.size, 0), sharing = canShare(made), many = made.length > 1;
  const face = m => {
    const kind = m.blob.type.split('/')[0], pic = h('span', { cls: 'pic' }, icon(m.sealed ? 'lock' : { image: 'file-image', video: 'film', audio: 'music' }[kind] || 'file-text'));
    if (m.sealed || !/^image|pdf$/.test(m.blob.type)) return pic;
    if (kind === 'image') { const u = URL.createObjectURL(m.blob); urls.push(u); pic.replaceChildren(h('img', { src: u, alt: '' })); } else {
      const item = wrap(new File([m.blob], m.name, { type: m.blob.type }));
      pdfs.thumb(item, 0).then(u => { if (u) pic.replaceChildren(h('img', { src: u, alt: '', onload: () => pdfs.close(item) })); }).catch(() => {});
    }
    return pic;
  };
  const about = m => {
    const now = size(m.blob.size), less = m.was && m.blob.size < m.was * .97;
    return less && tool.id.startsWith('compress') ? `${now}, was ${size(m.was)}` : [now, m.w && `${m.w} × ${m.h}`].filter(Boolean).join(', ');
  };
  sheet(many ? `${made.length} files ready` : 'Ready', close => {
    const send = h('button', { cls: 'big', onclick: async () => { await share(made); saved.yes = true; } }, icon('share'), IOS ? 'Save or share' : 'Share');
    const keep = h('button', { cls: 'big', onclick: async () => { try { await download(made, made.zip); saved.yes = true; if (!IOS) toast(many ? 'Saved as one zip file in Downloads.' : 'Saved in Downloads.'); } catch (e) { toast(explain(e)); } } }, icon('download'), many ? 'Download all as a zip' : 'Download');
    // On an iPhone the share panel is what saves to Photos and Files. Elsewhere it's a plain download.
    const order = sharing ? (IOS ? [send, keep] : [keep, send]) : [keep];
    order[0].classList.add('go');
    const one = !many && made[0].blob.type.startsWith('image/'), plays = !many && /^(video|audio)/.exec(made[0].blob.type)?.[0];
    const player = plays && h(plays, { controls: true, playsInline: true, preload: 'metadata' });
    if (player) { const u = URL.createObjectURL(made[0].blob); urls.push(u); player.src = u; }
    const words = !many && made[0].text;
    return h('div', { cls: `stack g-${tool.group}` },
      one ? h('div', { cls: 'preview' }, face(made[0]).firstChild) : player ? h('div', { cls: 'preview' }, player) : null,
      words && h('textarea', { cls: 'words', readOnly: true, 'aria-label': 'The text' }, words.length > 60000 ? `${words.slice(0, 60000)}\n\n(The rest is in the file.)` : words),
      words && h('button', { cls: 'big', onclick: async () => { try { await navigator.clipboard.writeText(words); toast('Copied.'); } catch { toast('Couldn’t copy. Select the text and copy it instead.'); } } }, icon('copy'), 'Copy the text'),
      h('ul', { cls: 'files made' }, made.slice(0, 5).map(m => h('li', {}, !one && face(m), h('span', { cls: 'txt' }, h('span', { cls: 'fname' }, m.name), h('span', { cls: 'hint' }, about(m)), m.note && h('span', { cls: 'hint' }, m.note))))),
      made.length > 5 && h('p', { cls: 'hint' }, `and ${made.length - 5} more, ${size(total)} in all`),
      made.missed?.length ? h('div', { cls: 'missed' }, h('strong', {}, `${plural(made.missed.length, tool.accepts[0] === 'image' ? 'photo' : 'file')} left out`), made.missed.slice(0, 4).map(t => h('p', {}, t))) : null,
      order,
      made.every(m => /pdf|image\/(jpeg|png|webp)|^video/.test(m.blob.type) && !m.sealed) && h('button', { cls: 'quiet', onclick: () => {
        waiting = made.map(m => wrap(new File([m.blob], m.name, { type: m.blob.type })));
        close(); location.hash = '#/';
      } }, 'Use in another tool'));
  }).then(() => urls.forEach(u => URL.revokeObjectURL(u)));
}

// ------------------------------------------------------------ moving around

async function route() {
  leave();
  leave = () => {};
  const id = location.hash.replace(/^#\/?/, '');
  if (id === 'shared') {
    const came = (await takeShared().catch(() => [])).map(wrap);
    waiting = came.filter(f => f.kind);
    if (came.length > waiting.length) toast('Pegboard takes PDFs, photos and videos. The rest was left out.');
    history.replaceState(null, '', '#/');
    home();
    return;
  }
  document.querySelectorAll('dialog').forEach(d => d.close());
  const [first, second] = id.split('/'), tool = TOOLS.find(t => t.id === first);
  if (first === 'form-kit') await formScreens(second); else tool ? toolScreen(tool) : home();
  scrollTo(0, 0);
  if (!tool) switchOver();
}
addEventListener('hashchange', route);

// On a computer, files can be dropped in too.
addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
addEventListener('drop', e => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  const ask = e.target.closest?.('.ask');
  if (ask) { ask.take(e.dataTransfer.files); return; }
  const came = [...e.dataTransfer.files].map(wrap).filter(f => f.kind);
  if (!came.length) { toast('Pegboard takes PDFs, photos and videos.'); return; }
  waiting = came;
  route();
});

route();

// ------------------------------------------------------------ new versions

/** Switches to it only on the home screen with nothing open, so no one's work is lost. */
function switchOver() {
  const idle = app.classList.contains('home') && !waiting.length && !document.querySelector('dialog[open]') && !Object.values(files).some(l => l.length) && !holding();
  if (fresh && idle) { fresh.postMessage('take over'); fresh = null; }
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = Boolean(navigator.serviceWorker.controller);
  let once = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !once) { once = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(r => {
    const ready = w => { if (w && navigator.serviceWorker.controller) { fresh = w; switchOver(); } };
    ready(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') ready(w); }); });
    // An app left open on the home screen for days still hears about new versions.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  }).catch(e => console.warn(e));
}
navigator.storage?.persist?.().catch(() => {});
