const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function checkFileExactAndValid(src) {
  const fullPath = path.join(root, src);
  assert(fs.existsSync(fullPath), `Missing asset: ${src}`);
  const dirEntries = fs.readdirSync(path.dirname(fullPath));
  assert(dirEntries.includes(path.basename(fullPath)), `Case mismatch for: ${src}`);
  const buf = fs.readFileSync(fullPath);
  if (src.endsWith('.png')) {
    assert.deepEqual([...buf.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `Invalid PNG header: ${src}`);
  } else if (src.endsWith('.jpg') || src.endsWith('.jpeg')) {
    assert.deepEqual([...buf.subarray(0, 2)], [0xff, 0xd8], `Invalid JPEG header: ${src}`);
  } else if (src.endsWith('.svg')) {
    assert(buf.toString('utf8').includes('<svg'), `Invalid SVG: ${src}`);
  } else if (src.endsWith('.mp4')) {
    assert.equal(buf.subarray(4, 8).toString('ascii'), 'ftyp', `Invalid MP4 header: ${src}`);
  } else {
    assert.fail(`Unexpected asset extension: ${src}`);
  }
}

// 1. Validate cache-busted Kanako home (no reference to old 01-home.png)
assert(html.includes('assets/showcase/kanako/01-home-v2.png'), 'Must use cache-busted Kanako home image');
assert(!html.includes('assets/showcase/kanako/01-home.png'), 'Must not reference old Kanako home path');

// 2. Validate every local image asset and navbar full name
// 3 hero icons + 4 app icons + 17 lifestyle bgs + 12 screenshots = 36
assert(html.includes('>Clark Gabriel E. Samson</a>'), 'Navbar must display full name');
const localImages = [...html.matchAll(/<img\b[^>]*src="(assets\/showcase\/[^"]+)"[^>]*>/g)];
assert.equal(localImages.length, 36, `Expected 36 local <img> tags, found ${localImages.length}`);
for (const [, src] of localImages) checkFileExactAndValid(src);

// 3. Validate every local MP4 video and poster (5 videos + 5 posters) + preload="auto"
const localVideos = [...html.matchAll(/<video\b[^>]*src="(assets\/showcase\/[^"]+)"[^>]*poster="(assets\/showcase\/[^"]+)"[^>]*>/g)];
assert.equal(localVideos.length, 5, `Expected 5 local <video> tags, found ${localVideos.length}`);
for (const [fullTag, src, poster] of localVideos) {
  checkFileExactAndValid(src);
  checkFileExactAndValid(poster);
  assert(fullTag.includes('preload="auto"'), `Expected preload="auto" on ${src}`);
}

// 4. Validate unique IDs and section order
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
assert.equal(new Set(ids).size, ids.length, 'All HTML IDs must be unique');
assert(html.indexOf('id="journey"') < html.indexOf('id="skills"'));
assert(html.indexOf('id="skills"') < html.indexOf('id="work"'));
assert(html.indexOf('id="work"') < html.indexOf('id="contact"'));

// 5. Validate projects, 4 carousels, and exact ordering (Flashcards at very bottom, MoshiMoshi skipped)
const workSection = html.slice(html.indexOf('id="work"'), html.indexOf('id="contact"'));
for (const name of ['Kanako', 'NeoGlide Launcher', 'PocketDex', 'Flashcards']) {
  assert(new RegExp(`<h3[^>]*>${name}</h3>`).test(workSection), `Missing project heading: ${name}`);
}
for (const cid of ['kanako-carousel', 'neoglide-carousel', 'pocketdex-carousel', 'flashcards-carousel']) {
  assert(workSection.includes(`id="${cid}"`), `Missing carousel: ${cid}`);
}
const order = ['kanako-title', 'neoglide-title', 'pocketdex-title', 'flashcards-title']
  .map(id => workSection.indexOf(`id="${id}"`));
assert(order.every((pos, i) => pos > 0 && (i === 0 || pos > order[i - 1])), 'Projects must appear in requested order: Kanako, NeoGlide, PocketDex, Flashcards');
assert(!html.includes('MoshiMoshi'), 'MoshiMoshi should be skipped for now');
assert(!html.includes('Captures coming next'), 'No placeholder teaser cards allowed');
assert(!html.includes('TripTrack'), 'TripTrack should be removed');

// 6. Validate phone-screen clipping & landscape frame CSS
assert(/\.phone-screen\s*\{[^}]*display:\s*block[^}]*overflow:\s*hidden/s.test(html), '.phone-screen must be display: block with overflow: hidden');
assert(/\.phone-frame\s*\{[^}]*display:\s*block[^}]*overflow:\s*hidden/s.test(html), '.phone-frame must be display: block with overflow: hidden');
assert(/\.phone-frame--landscape\s*\{[^}]*aspect-ratio:\s*20\s*\/\s*9/s.test(html), '.phone-frame--landscape must exist');

// 7. Validate tools, career facts, CV link, and no duplicate Managed Google Play
for (const tool of ['Antigravity', 'Codex', 'Google AI Studio', 'Google Play', 'Google Play Console', 'Google Cloud', 'Cloudflare']) {
  const re = new RegExp(`>${tool}</span>`, 'g');
  assert.equal((html.match(re) || []).length, 2, `Expected ${tool} twice in marquee tracks`);
}
assert(html.includes('March 2019 – March 2021'));
assert(html.includes('July 2021 – March 2023'));
assert(html.includes('April 2023 – September 2025'));
assert(html.includes('Google:</strong> Android Enterprise Technical Support Expert'));
assert(html.includes('https://github.com/klarkengkoy/klarkengkoy/raw/refs/heads/main/Samson%20CV%202026.pdf'));
assert.equal((html.match(/>Gemini Notebook</g) || []).length, 2);
assert(!html.includes('formerly NotebookLM'));
const skillsSection = html.slice(html.indexOf('id="skills"'), html.indexOf('id="work"'));
assert(!skillsSection.includes('>Java<'), 'Java must not appear in Modern Android stack');
assert.equal((skillsSection.match(/Managed Google Play/g) || []).length, 1);

// 8. Exercise interactive script (theme, autoplay init, carousel, image & video lightbox)
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 2);
const storage = new Map();
const attrs = { 'data-theme': 'light' };
const htmlEl = { getAttribute: n => attrs[n] ?? null, setAttribute: (n, v) => { attrs[n] = v; } };
function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    toggle: (cls, force) => force === undefined ? (set.has(cls) ? set.delete(cls) : set.add(cls)) : (force ? set.add(cls) : set.delete(cls)),
    remove: cls => set.delete(cls),
    contains: cls => set.has(cls)
  };
}
const themeToggle = { attrs: {}, listeners: {}, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(e, cb) { this.listeners[e] = cb; } };
const navToggle = { expanded: 'false', listeners: {}, getAttribute() { return this.expanded; }, setAttribute(_, v) { this.expanded = v; }, addEventListener(e, cb) { this.listeners[e] = cb; } };
const mobileNav = { classList: makeClassList(), querySelectorAll: () => [] };
const yearEl = { textContent: '' };
const viewerTitle = { textContent: '' };
const viewerSub = { textContent: '' };
const viewerImage = { hidden: true, removeAttribute(n) { delete this[n]; } };
const viewerVideo = { hidden: true, paused: true, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; }, removeAttribute(n) { delete this[n]; } };
const closeBtn = { listeners: {}, addEventListener(e, cb) { this.listeners[e] = cb; } };
const viewer = {
  open: false, listeners: {},
  querySelector: sel => sel === '.viewer-img' ? viewerImage : sel === '.viewer-video' ? viewerVideo : closeBtn,
  addEventListener(e, cb) { this.listeners[e] = cb; },
  showModal() { this.open = true; },
  close() { this.open = false; this.listeners.close(); }
};
const mockVideo = {
  muted: false, defaultMuted: false, playsInline: false, loop: false, paused: true, dataset: {}, listeners: {},
  play() { this.paused = false; return Promise.resolve(); },
  pause() { this.paused = true; },
  addEventListener(e, cb) { this.listeners[e] = cb; },
  removeAttribute() {}
};
const cards = [
  { offsetLeft: 0, dataset: { viewerType: 'image', viewerSrc: 'assets/showcase/kanako/01-home-v2.png', viewerTitle: 'Home', viewerSub: 'Sub 1' }, querySelector: () => ({ alt: 'Home alt' }), getBoundingClientRect: () => ({ width: 308 }) },
  { offsetLeft: 324, dataset: { viewerType: 'video', viewerSrc: 'assets/showcase/kanako/02-floating-reader.mp4', viewerPoster: 'assets/showcase/kanako/02-floating-reader-poster.jpg', viewerTitle: 'Clip', viewerSub: 'Sub 2' }, querySelector: () => null, getBoundingClientRect: () => ({ width: 308 }) }
];
const buttons = [-1, 1].map(dir => ({ hidden: false, dataset: { direction: String(dir) }, listeners: {}, addEventListener(e, cb) { this.listeners[e] = cb; } }));
const dotsWrap = { appendChild() {} };
const carousel = {
  id: 'test-carousel', offsetLeft: 0, scrollLeft: 0, scrollWidth: 972, clientWidth: 620, listeners: {},
  querySelectorAll: () => cards,
  scrollBy({ left }) { this.scrollLeft = Math.max(0, Math.min(this.scrollWidth - this.clientWidth, this.scrollLeft + left)); },
  scrollTo({ left }) { this.scrollLeft = Math.max(0, Math.min(this.scrollWidth - this.clientWidth, left)); },
  addEventListener(e, cb) { this.listeners[e] = cb; },
  focus() {}
};
const byId = { 'year': yearEl, 'theme-toggle': themeToggle, 'mobile-nav': mobileNav, 'viewer-title': viewerTitle, 'viewer-sub': viewerSub, 'copy-email': null };
const documentMock = {
  activeElement: null, documentElement: htmlEl,
  getElementById: id => byId[id] ?? null,
  createElement: () => ({ className: '', type: '', attrs: {}, listeners: {}, classList: makeClassList(), setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(e, cb) { this.listeners[e] = cb; } }),
  querySelector: sel => sel === '.nav-toggle' ? navToggle : sel === '.image-viewer' ? viewer : sel === '[data-dots-for="test-carousel"]' ? dotsWrap : null,
  querySelectorAll: sel => sel === '.feature-carousel' ? [carousel] : sel === '[data-carousel="test-carousel"]' ? buttons : sel === '.feature-carousel video' ? [mockVideo] : []
};
vm.runInNewContext(scripts[1][1], {
  document: documentMock,
  window: { matchMedia: () => ({ matches: false }) },
  localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
  navigator: { clipboard: { writeText: async () => {} } },
  setTimeout: () => 0
});

// Verify autoplay manager attempted to mute & play immediately
assert.equal(mockVideo.muted, true);
assert.equal(mockVideo.defaultMuted, true);
assert.equal(mockVideo.paused, false);
// Verify lightbox open/close for video
carousel.listeners.click({ target: { closest: () => cards[1] } });
assert.equal(viewer.open, true);
assert.equal(viewerVideo.paused, false);
closeBtn.listeners.click();
assert.equal(viewerVideo.paused, true);

console.log('Profile checks passed: full name, 36 images, 5 MP4s (preload=auto) + posters, 4 carousels, MoshiMoshi skipped, Flashcards at bottom.');
