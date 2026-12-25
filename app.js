import * as pdfjs from './vendor/pdf.min.mjs';
import { findForTarget, formatSize } from './core.js';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const MAX_PAGES = 40;
const MAX_SIDE = 2200;
const $ = (id) => document.getElementById(id);
const items = []; // { file, pages: [{canvas, width, height}], isPdf, rotation, output }
let current = 0;
let generation = 0;
let timer;

const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), {
  width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)),
});
const toBlob = (canvas, type, q) => new Promise((ok, fail) =>
  canvas.toBlob((b) => (b ? ok(b) : fail(new Error('Gagal mengompres'))), type, q));

async function load(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isPdf) {
    const bitmap = await createImageBitmap(file);
    const canvas = canvasOf(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close();
    return { file, isPdf, rotation: 0, pages: [{ canvas, width: canvas.width, height: canvas.height }] };
  }
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PAGES) throw new Error(`PDF lebih dari ${MAX_PAGES} halaman`);
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      // 200 dpi, limited so very large pages do not exhaust memory.
      const viewport = page.getViewport({ scale: Math.min(200 / 72, MAX_SIDE / Math.max(width, height)) });
      const canvas = canvasOf(viewport.width, viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      pages.push({ canvas, width, height });
    }
    return { file, isPdf, rotation: 0, pages };
  } finally {
    await task.destroy();
  }
}

function settings() {
  return {
    mode: document.querySelector('input[name=mode]:checked').value,
    target: Number($('target').value) * 1024,
    scale: $('scale').value / 100,
    quality: Number($('quality').value),
    format: $('format').value,
    gray: $('gray').checked,
    watermark: $('watermark').value.trim(),
  };
}

function draw(source, scale, rotation, opts) {
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const turned = rotation % 180 !== 0;
  const canvas = canvasOf(turned ? h : w, turned ? w : h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // JPG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  if (opts.gray) ctx.filter = 'grayscale(1)';
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  ctx.restore();
  // Safari ignores ctx.filter, so convert pixels there.
  if (opts.gray && !('filter' in ctx)) {
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    ctx.putImageData(image, 0, 0);
  }
  if (opts.watermark) {
    const size = Math.max(10, Math.round(canvas.width / 28));
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillStyle = 'rgba(200, 0, 0, 0.3)';
    ctx.textAlign = 'center';
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(-Math.PI / 7);
    const reach = Math.hypot(canvas.width, canvas.height) / 2;
    const step = ctx.measureText(opts.watermark).width + size * 3;
    for (let y = -reach; y <= reach; y += size * 5) {
      for (let x = -reach; x <= reach; x += step) ctx.fillText(opts.watermark, x, y);
    }
  }
  return canvas;
}

// Returns { blob, size, preview, ext } for one file at a given scale and quality.
async function encode(item, scale, quality, opts) {
  const asPdf = item.isPdf || opts.format === 'pdf';
  const type = asPdf ? 'image/jpeg' : opts.format;
  const doc = asPdf ? await PDFLib.PDFDocument.create() : null;
  let preview;
  for (const page of item.pages) {
    const canvas = draw(page.canvas, scale, item.rotation, opts);
    const blob = await toBlob(canvas, type, quality / 100);
    preview ??= blob;
    if (!asPdf) {
      const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
      return { blob, size: blob.size, preview, ext };
    }
    const turned = item.rotation % 180 !== 0;
    const w = turned ? page.height : page.width;
    const h = turned ? page.width : page.height;
    const image = await doc.embedJpg(await blob.arrayBuffer());
    doc.addPage([w, h]).drawImage(image, { x: 0, y: 0, width: w, height: h });
  }
  const blob = new Blob([await doc.save()], { type: 'application/pdf' });
  return { blob, size: blob.size, preview, ext: 'pdf' };
}

class Stale extends Error {}

async function process(item, opts, run) {
  const step = async (scale, quality) => {
    if (run !== generation) throw new Stale();
    return encode(item, scale, quality, opts);
  };
  if (opts.mode === 'manual') {
    return { scale: opts.scale, quality: opts.quality, result: await step(opts.scale, opts.quality), fits: true };
  }
  return findForTarget(step, opts.target);
}

function setImage(img, blob) {
  if (img.src) URL.revokeObjectURL(img.src);
  img.src = URL.createObjectURL(blob);
}

function renderList() {
  $('list').replaceChildren(...items.map((item, i) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-current', String(i === current));
    const out = item.output ? ` → ${formatSize(item.output.result.size)}` : '';
    button.textContent = `${item.file.name} (${formatSize(item.file.size)}${out})`;
    button.onclick = () => { current = i; showBefore(); schedule(); };
    li.append(button);
    return li;
  }));
}

async function showBefore() {
  const item = items[current];
  const canvas = draw(item.pages[0].canvas, 1, item.rotation, {});
  setImage($('before'), await toBlob(canvas, 'image/png'));
}

async function update() {
  const run = ++generation;
  const item = items[current];
  if (!item) return;
  const opts = settings();
  if (opts.mode === 'target' && !(opts.target > 0)) return;
  $('download').disabled = true;
  $('status').textContent = 'Menghitung…';
  $('sizeOut').textContent = '…';
  $('fromOut').textContent = '';
  try {
    const output = await process(item, opts, run);
    if (run !== generation) return;
    item.output = output;
    const { result, scale, quality, fits } = output;
    const notes = [
      `Skala ${Math.round(scale * 100)}%, kualitas ${quality}`,
    ];
    if (!fits) notes.push('Target tidak tercapai, ini hasil terkecil yang didapat');
    else if (result.size > item.file.size) notes.push('Lebih besar dari file asli');
    if (opts.mode === 'target' && (scale < 0.5 || !fits)) notes.push('Periksa apakah tulisan masih terbaca');
    if (item.isPdf) notes.push('Halaman PDF diubah jadi gambar, teks tidak bisa diseleksi');
    $('sizeOut').textContent = formatSize(result.size);
    $('fromOut').textContent = `dari ${formatSize(item.file.size)}`
      + (result.size < item.file.size ? `, hemat ${Math.round((1 - result.size / item.file.size) * 100)}%` : '');
    $('meter').value = Math.min(1, result.size / item.file.size);
    $('status').dataset.warn = String(!fits);
    $('status').textContent = `${notes.join('. ')}.`;
    setImage($('after'), result.preview);
    $('download').disabled = false;
    renderList();
  } catch (error) {
    if (!(error instanceof Stale)) $('status').textContent = `Gagal: ${error.message}`;
  }
}

function schedule() {
  generation++; // cancel work in progress
  $('download').disabled = true;
  renderList();
  clearTimeout(timer);
  timer = setTimeout(update, 250);
}

async function addFiles(files) {
  const errors = [];
  $('app').hidden = false;
  $('drop').hidden = true;
  $('status').textContent = 'Membaca file…';
  for (const file of files) {
    try { items.push(await load(file)); }
    catch (error) { errors.push(`${file.name}: ${error.message}`); }
  }
  if (errors.length) alert(`Tidak bisa dibuka:\n${errors.join('\n')}`);
  if (!items.length) { $('app').hidden = true; $('drop').hidden = false; return; }
  await showBefore();
  schedule();
}

$('file').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
for (const type of ['dragover', 'drop']) {
  addEventListener(type, (e) => {
    e.preventDefault();
    if (type === 'drop') addFiles([...e.dataTransfer.files]);
  });
}

function changed() {
  const manual = settings().mode === 'manual';
  $('manualBox').hidden = !manual;
  $('targetBox').hidden = manual;
  for (const b of document.querySelectorAll('[data-kb]')) b.setAttribute('aria-pressed', String(b.dataset.kb === $('target').value));
  $('scaleOut').textContent = `${$('scale').value}%`;
  $('qualityOut').textContent = $('quality').value;
  for (const item of items) delete item.output;
  schedule();
}
for (const el of document.querySelectorAll('input[name=mode], #target, #scale, #quality, #format, #gray, #watermark')) {
  el.addEventListener('input', changed);
}
for (const button of document.querySelectorAll('[data-kb]')) {
  button.onclick = () => { $('target').value = button.dataset.kb; changed(); };
}
$('rotate').onclick = () => {
  const item = items[current];
  item.rotation = (item.rotation + 90) % 360;
  delete item.output;
  showBefore();
  schedule();
};
$('zoom').oninput = () => {
  for (const id of ['before', 'after']) $(id).style.width = `${$('zoom').value}%`;
};

// Downloads every loaded file with the current settings.
$('download').onclick = async () => {
  const run = generation;
  const opts = settings();
  const missed = [];
  $('download').disabled = true;
  try {
    for (const item of items) {
      $('status').textContent = `Menyiapkan ${item.file.name}…`;
      item.output ??= await process(item, opts, run);
      if (run !== generation) return;
      if (!item.output.fits) missed.push(item.file.name);
      const { blob, ext } = item.output.result;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${item.file.name.replace(/\.[^.]+$/, '')}-kompres.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    renderList();
    $('status').textContent = missed.length
      ? `Selesai. Target tidak tercapai untuk: ${missed.join(', ')}`
      : 'Selesai diunduh.';
  } catch (error) {
    if (!(error instanceof Stale)) $('status').textContent = `Gagal: ${error.message}`;
  } finally {
    if (run === generation) $('download').disabled = false;
  }
};

for (const el of document.querySelectorAll('input[name=view]')) {
  el.onchange = () => {
    for (const id of ['before', 'after']) $(id).hidden = id !== el.value;
  };
}
$('clear').onclick = () => {
  generation++;
  clearTimeout(timer);
  items.length = 0;
  current = 0;
  for (const id of ['before', 'after']) $(id).removeAttribute('src');
  $('app').hidden = true;
  $('drop').hidden = false;
};
document.querySelector('[data-kb="200"]').setAttribute('aria-pressed', 'true');
