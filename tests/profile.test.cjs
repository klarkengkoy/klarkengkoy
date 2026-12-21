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

// 1. Validate cache-busted Kanako home & navbar full name
assert(html.includes('assets/showcase/kanako/01-home-v2.png'), 'Must use cache-busted Kanako home image');
assert(!html.includes('assets/showcase/kanako/01-home.png'), 'Must not reference old Kanako home path');
assert(html.includes('>Clark Gabriel E. Samson</a>'), 'Navbar must display full name');

// 2. Validate every local image asset (3 hero + 5 app icons + 22 bgs + 16 screenshots = 46)
const localImages = [...html.matchAll(/<img\b[^>]*src="(assets\/showcase\/[^"]+)"[^>]*>/g)];
assert.equal(localImages.length, 46, `Expected 46 local <img> tags, found ${localImages.length}`);
for (const [, src] of localImages) checkFileExactAndValid(src);

// 3. Validate every local MP4 video and poster (6 videos + 6 posters) + preload="auto"
const localVideos = [...html.matchAll(/<video\b[^>]*src="(assets\/showcase\/[^"]+)"[^>]*poster="(assets\/showcase\/[^"]+)"[^>]*>/g)];
assert.equal(localVideos.length, 6, `Expected 6 local <video> tags, found ${localVideos.length}`);
for (const [fullTag, src, poster] of localVideos) {
  checkFileExactAndValid(src);
  checkFileExactAndValid(poster);
  assert(fullTag.includes('preload="auto"'), `Expected preload="auto" on ${src}`);
}

// 4. Validate unique IDs, section order, and accessible dot containers
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
assert.equal(new Set(ids).size, ids.length, 'All HTML IDs must be unique');
assert(html.indexOf('id="journey"') < html.indexOf('id="skills"'));
assert(html.indexOf('id="skills"') < html.indexOf('id="work"'));
assert(html.indexOf('id="work"') < html.indexOf('id="contact"'));
assert.equal((html.match(/class="carousel-dots"[^>]*role="group"/g) || []).length, 5, 'All 5 dot groups must be accessible');

// 5. Validate projects, 5 carousels, and exact ordering
const workSection = html.slice(html.indexOf('id="work"'), html.indexOf('id="contact"'));
for (const name of ['Kanako', 'NeoGlide Launcher', 'PocketDex', 'MoshiMoshi', 'Flashcards']) {
  assert(new RegExp(`<h3[^>]*>${name}</h3>`).test(workSection), `Missing project heading: ${name}`);
}
for (const cid of ['kanako-carousel', 'neoglide-carousel', 'pocketdex-carousel', 'moshimoshi-carousel', 'flashcards-carousel']) {
  assert(workSection.includes(`id="${cid}"`), `Missing carousel: ${cid}`);
}
const order = ['kanako-title', 'neoglide-title', 'pocketdex-title', 'moshimoshi-title', 'flashcards-title']
  .map(id => workSection.indexOf(`id="${id}"`));
assert(order.every((pos, i) => pos > 0 && (i === 0 || pos > order[i - 1])), 'Projects must appear in requested order: Kanako, NeoGlide, PocketDex, MoshiMoshi, Flashcards');
assert(!html.includes('TripTrack'), 'TripTrack should be removed');

// 6. Exercise infinite looping carousel, autoplay manager, and lightbox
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

// Mock 3 cards of width 300 + gap 24 = 324px step, 3x cloned track = 9 cards
const STEP = 324;
const trackItems = [];
const recomputeOffsets = () => {
  trackItems.forEach((item, idx) => { item.offsetLeft = idx * STEP; });
};
function makeCard(id, type = 'image') {
  const card = {
    id,
    offsetLeft: 0,
    attrs: {},
    dataset: {
      viewerType: type,
      viewerSrc: type === 'video' ? 'assets/showcase/kanako/02-floating-reader.mp4' : `assets/showcase/kanako/01-home-v2.png`,
      viewerPoster: 'assets/showcase/kanako/02-floating-reader-poster.jpg',
      viewerTitle: `Card ${id}`,
      viewerSub: `Sub ${id}`
    },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelector: () => ({ alt: `Alt ${id}` }),
    querySelectorAll: () => [],
    cloneNode() { return makeCard(`${id}-clone`, type); }
  };
  return card;
}
const realCards = [makeCard('0', 'image'), makeCard('1', 'video'), makeCard('2', 'image')];
trackItems.push(...realCards);
recomputeOffsets();

const buttons = [-1, 1].map(dir => ({ hidden: false, dataset: { direction: String(dir) }, listeners: {}, addEventListener(e, cb) { this.listeners[e] = cb; } }));
const createdDots = [];
const dotsWrap = { appendChild(el) { createdDots.push(el); } };

const carousel = {
  id: 'test-carousel', offsetLeft: 0, scrollLeft: 0, scrollWidth: 972, offsetWidth: 620, style: {}, listeners: {},
  querySelectorAll: () => [...realCards],
  insertBefore(node, ref) {
    const i = trackItems.indexOf(ref);
    trackItems.splice(i, 0, node);
    recomputeOffsets();
    this.scrollWidth = trackItems.length * STEP;
  },
  appendChild(node) {
    trackItems.push(node);
    recomputeOffsets();
    this.scrollWidth = trackItems.length * STEP;
  },
  scrollTo({ left }) { this.scrollLeft = left; },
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
  setTimeout: () => 0,
  clearTimeout: () => {}
});

// Verify 3x cloned track created cleanly & aligned at realCard[0]
assert.equal(trackItems.length, 9, '3 real cards should produce 9 items (3 head + 3 real + 3 tail)');
assert.equal(trackItems[0].attrs['aria-hidden'], 'true');
assert.equal(trackItems[0].attrs['tabindex'], '-1');
assert.equal(carousel.scrollLeft, 3 * STEP, 'Should initialize at real card 0');
assert.equal(createdDots.length, 3);
assert.equal(createdDots[0].classList.contains('is-active'), true);

// Forward step through all dots and wrap from last (2) back to first (0)
buttons[1].listeners.click(); // 0 -> 1
assert.equal(carousel.scrollLeft, 4 * STEP);
assert.equal(createdDots[1].classList.contains('is-active'), true);
buttons[1].listeners.click(); // 1 -> 2
assert.equal(carousel.scrollLeft, 5 * STEP);
assert.equal(createdDots[2].classList.contains('is-active'), true);
buttons[1].listeners.click(); // 2 -> tail clone 0 (dot 0 active!)
assert.equal(carousel.scrollLeft, 6 * STEP);
assert.equal(createdDots[0].classList.contains('is-active'), true);
carousel.listeners.scrollend();
assert.equal(carousel.scrollLeft, 3 * STEP, 'scrollend must silently normalize tail clone 0 back to real card 0');

// Backward wrap from first (0) to last (2)
buttons[0].listeners.click();
assert.equal(carousel.scrollLeft, 2 * STEP, 'Prev on card 0 slides into head clone of last card');
assert.equal(createdDots[2].classList.contains('is-active'), true);
carousel.listeners.scrollend();
assert.equal(carousel.scrollLeft, 5 * STEP, 'scrollend must silently normalize head clone 2 back to real card 2');

// Direct click on dot 0 then dot 2 (all dots reachable!)
createdDots[0].listeners.click();
assert.equal(carousel.scrollLeft, 3 * STEP);
assert.equal(createdDots[0].classList.contains('is-active'), true);
createdDots[2].listeners.click();
assert.equal(carousel.scrollLeft, 5 * STEP);
assert.equal(createdDots[2].classList.contains('is-active'), true);

// Autoplay & video lightbox still work
assert.equal(mockVideo.muted, true);
assert.equal(mockVideo.paused, false);
carousel.listeners.click({ target: { closest: () => realCards[1] } });
assert.equal(viewer.open, true);
assert.equal(viewerVideo.paused, false);
closeBtn.listeners.click();
assert.equal(viewerVideo.paused, true);

console.log('Profile checks passed: 46 images, 6 MP4 videos + posters, 5 infinite carousels (Kanako, NeoGlide, PocketDex, MoshiMoshi, Flashcards), autoplay & lightbox verified.');
