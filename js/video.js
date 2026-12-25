// Video work, with Mediabunny and the phone's own video chip. Nothing is re-made unless it has to be.
import { Say, size } from './ui.js';
import { stem } from './files.js';

let lib;
const media = () => lib ??= import('../vendor/mediabunny.js');
const MOST = 400e6; // bytes a finished clip may take, so the browser doesn't run out of memory
const cant = name => new Say(`${name} couldn’t be opened. It may be damaged, or a kind of video this phone can’t read.`);

async function open(item) {
  const m = await media(), input = new m.Input({ source: new m.BlobSource(item.file), formats: m.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack(), sound = await input.getPrimaryAudioTrack();
    if (!video && !sound) throw 0;
    return { m, input, video, sound, long: await input.computeDuration() };
  } catch (e) { console.warn(e); throw cant(item.name); }
}

/** Runs a conversion into memory and gives back the file. */
async function convert(item, { m, input }, format, options, progress, label) {
  const target = new m.BufferTarget(), output = new m.Output({ format, target });
  // Tags are left out, as phones store where a video was filmed there.
  const job = await m.Conversion.init({ input, output, tags: {}, tracks: 'primary', showWarnings: false, ...options });
  if (!job.isValid) return { failed: job.discardedTracks.map(d => d.reason) };
  let stop = null;
  job.onProgress = p => { try { progress(p, label); } catch (e) { stop ??= e; job.cancel(); } };
  try { await job.execute(); } catch (e) { throw stop || e; }
  const kinds = new Set(job.utilizedTracks.map(t => t.type));
  return { blob: new Blob([target.buffer], { type: format.mimeType.split(';')[0] }), ext: format.fileExtension, kinds, lost: job.discardedTracks.filter(d => d.reason !== 'discarded_by_user') };
}

/** MP4 where it can hold what's inside, else WebM. */
async function sameFormat({ m, video, sound }, withSound) {
  const mp4 = new m.Mp4OutputFormat({ fastStart: 'in-memory' }), codecs = [await video?.getCodec?.() ?? video?.codec, withSound ? await sound?.getCodec?.() ?? sound?.codec : null].filter(Boolean);
  const web = new m.WebMOutputFormat(), fits = f => codecs.every(c => f.getSupportedCodecs().includes(c));
  return codecs.every(c => ['vp8', 'vp9', 'opus', 'vorbis'].includes(c)) && fits(web) ? web : fits(mp4) ? mp4 : fits(web) ? web : mp4;
}

const roomy = (item, part = 1) => { if (item.file.size * part > MOST) throw new Say(`That would make a file of about ${size(item.file.size * part)}, too big for a phone browser. Use a shorter part, or the Windows app.`); };

export async function trim(item, { from, to, cut }, progress) {
  const it = await open(item);
  if (!it.video) throw new Say(`${item.name} has no picture, only sound.`);
  to = Math.min(to, it.long);
  if (to - from < .1) throw new Say('Choose a longer part.');
  roomy(item, (to - from) / it.long);
  const whole = from < .02, name = `${stem(item.name)} trimmed`, copy = { mode: 'forced', shiftTolerance: Infinity, region: 'expand' }, span = { start: from, end: to };
  // Cutting at an exact moment means making the picture again. Starting where a full picture is stored doesn't.
  if (cut === 'exact' && !whole) {
    const format = new it.m.Mp4OutputFormat({ fastStart: 'in-memory' }), codec = await it.m.canEncodeVideo('avc') ? 'avc' : null;
    if (codec) {
      const r = await convert(item, it, format, { trim: span, copy: { shiftTolerance: .05 }, video: { codec, forceTranscode: true, quality: new it.m.Quality('high') } }, progress, 'Cutting the video').catch(e => { if (e instanceof Say || e?.name === 'Gone') throw e; console.warn(e); return { failed: [String(e)] }; });
      if (r.blob && r.kinds.has('video') && !(it.sound && r.lost.length)) return { name: `${name}${r.ext}`, blob: r.blob };
    }
  }
  const again = await open(item), r = await convert(item, again, await sameFormat(again, true), { trim: span, copy }, progress, 'Cutting the video');
  if (!r.blob || !r.kinds.has('video')) throw new Say('This phone can’t cut this kind of video. Try the Windows app.');
  return { name: `${name}${r.ext}`, blob: r.blob, note: whole ? '' : 'Full quality kept. The clip can start a moment before the point you chose.' };
}

export async function mute(item, progress) {
  const it = await open(item);
  if (!it.video) throw new Say(`${item.name} has no picture, only sound.`);
  if (!it.sound) throw new Say(`${item.name} already has no sound.`);
  roomy(item);
  const r = await convert(item, it, await sameFormat(it, false), { audio: { discard: true }, copy: { mode: 'forced', shiftTolerance: Infinity } }, progress, 'Taking the sound out');
  if (!r.blob || !r.kinds.has('video')) throw new Say('This phone can’t change this kind of video. Try the Windows app.');
  return { name: `${stem(item.name)} no sound${r.ext}`, blob: r.blob };
}

export async function audio(item, format, progress) {
  const it = await open(item), { m } = it, base = stem(item.name);
  if (!it.sound) throw new Say(`${item.name} has no sound.`);
  const codec = await it.sound.getCodec?.() ?? it.sound.codec, label = 'Saving the sound';
  if (format === 'mp3') { const { registerMp3Encoder } = await import('../vendor/mp3-encoder.js'); if (!registered) { registerMp3Encoder(); registered = true; } }
  if (format !== 'm4a') roomy(item, it.long * (format === 'wav' ? 192000 : 24000) / item.file.size);
  const kind = { mp3: () => new m.Mp3OutputFormat(), wav: () => new m.WavOutputFormat(), m4a: () => new m.Mp4OutputFormat({ fastStart: 'in-memory' }) }[format];
  const sound = { mp3: { codec: 'mp3', quality: new m.Quality('high') }, wav: { codec: 'pcm-s16' }, m4a: codec === 'aac' ? {} : { codec: 'aac', quality: new m.Quality('high') } }[format];
  const r = await convert(item, it, kind(), { video: { discard: true }, audio: sound }, progress, label).catch(e => { if (e instanceof Say || e?.name === 'Gone') throw e; console.warn(e); return {}; });
  const type = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' }[format];
  let blob = r.blob && r.kinds.has('audio') ? r.blob : null;
  if (!blob && format !== 'm4a') blob = await olderWay(item, kind(), sound, progress, label);
  if (!blob) throw new Say(format === 'm4a' ? 'This phone can’t save this sound as M4A. Choose MP3 or WAV.' : 'This phone can’t read the sound in this video. Try the Windows app.');
  return { name: `${base}.${format}`, blob: blob.slice(0, blob.size, type) };
}
let registered = false;

/** Phones whose browser can't take sound apart piece by piece can still decode it all at once. */
async function olderWay(item, format, config, progress, label) {
  try {
    const it = await open(item), { m } = it;
    let data;
    if (item.file.size < 3e7) data = await item.file.arrayBuffer(); else {
      const r = await convert(item, it, new m.Mp4OutputFormat({ fastStart: 'in-memory' }), { video: { discard: true }, copy: { mode: 'forced', shiftTolerance: Infinity } }, () => progress(.1, label), label);
      data = await r.blob.arrayBuffer();
    }
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext, rate = await it.sound.getSampleRate?.() ?? it.sound.sampleRate ?? 48000;
    const whole = await new Offline(2, 1, rate).decodeAudioData(data), target = new m.BufferTarget(), output = new m.Output({ format, target }), source = new m.AudioBufferSource(config);
    output.addAudioTrack(source);
    await output.start();
    const step = rate * 4;
    for (let at = 0; at < whole.length; at += step) {
      progress(.2 + .8 * at / whole.length, label);
      const n = Math.min(step, whole.length - at), piece = new AudioBuffer({ length: n, numberOfChannels: whole.numberOfChannels, sampleRate: whole.sampleRate });
      for (let c = 0; c < whole.numberOfChannels; c++) piece.copyToChannel(whole.getChannelData(c).subarray(at, at + n), c);
      await source.add(piece);
    }
    await output.finalize();
    return new Blob([target.buffer]);
  } catch (e) { if (e instanceof Say || e?.name === 'Gone') throw e; console.warn(e); return null; }
}

/** A still from a video, for the list. Resolves to nothing if the phone won't draw one. */
export function still(item) {
  return new Promise(done => {
    const v = document.createElement('video'), url = URL.createObjectURL(item.file);
    const end = u => { clearTimeout(late); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); done(u); }, late = setTimeout(() => end(''), 6000);
    Object.assign(v, { muted: true, playsInline: true, preload: 'auto' });
    v.onerror = () => end('');
    v.onloadeddata = () => { item.long = v.duration; item.w = v.videoWidth; item.h = v.videoHeight; v.currentTime = Math.min(.5, v.duration / 3 || 0); };
    v.onseeked = () => {
      const k = 160 / Math.min(v.videoWidth, v.videoHeight), c = Object.assign(document.createElement('canvas'), { width: v.videoWidth * k, height: v.videoHeight * k });
      try { c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => end(b ? URL.createObjectURL(b) : ''), 'image/jpeg', .8); } catch { end(''); }
    };
    v.src = url;
  });
}
