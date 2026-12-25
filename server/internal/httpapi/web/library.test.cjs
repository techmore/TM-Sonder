const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function catalog(items, progress = [], detailTools = false, insightsTools = false) {
  const source = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  // A minimal DOM: visibleItems() reads the filter selects through $, and the
  // book-part tests need to drive them ("watched" / "unwatched").
  const fields = { q: '', watched: 'all', sort: 'title', coverFilter: 'all' };
  const nodes = new Map();
  const preferences = new Map();
  const $ = sel => {
    const key = String(sel).replace(/^[#.]/, '');
    if (nodes.has(key)) return nodes.get(key);
    const node = { dataset: {}, hidden: false, style: {},
             classList: { toggle(){}, add(){}, remove(){}, contains(){ return false; } },
             listeners: {}, attributes: {},
             addEventListener(event, handler){ this.listeners[event] = handler; },
             removeEventListener(event, handler){ if (this.listeners[event] === handler) delete this.listeners[event]; }, querySelector(){ return null; },
             querySelectorAll(){ return []; }, setAttribute(name, value){ this.attributes[name] = String(value); },
             getAttribute(name){ return this.attributes[name] ?? null; },
             appendChild(){}, remove(){}, focus(){}, closest(){ return null; },
             textContent: '', innerHTML: '', load(){ this.playbackRate = 1; },
             play(){ this.paused = false; return Promise.resolve(); },
             pause(){ this.paused = true; }, duration: 0, currentTime: 0, paused: true, src: '' };
    // The selects are read through `.value`, and a test has to be able to set
    // them, so the property reads and writes the shared field rather than a copy.
    Object.defineProperty(node, 'value', {
      get() { return fields[key] ?? ''; }, set(v) { fields[key] = v; }, configurable: true,
    });
    nodes.set(key, node);
    return node;
  };
  const context = vm.createContext({ window: { Sonder: {
    api: value => value,
    escapeHTML: value => String(value),
    formatTime: value => String(value),
  } }, $, document: { createElement: () => ({ canPlayType: () => 'probably' }),
                     addEventListener(){}, querySelector: $, querySelectorAll(){ return []; },
                     body: { classList: { add(){}, remove(){}, contains(){ return false; } } } },
    URL, navigator: {}, setTimeout: () => 1, clearTimeout(){},
    localStorage: {
      getItem: key => preferences.get(key) ?? null,
      setItem: (key, value) => preferences.set(key, String(value)),
      removeItem: key => preferences.delete(key),
    } });
  let fakeNow = 0;
  context.performance = { now: () => fakeNow };
  context.fields = fields;
  vm.runInContext(source.slice(0, source.indexOf('    function seasonLabel')), context);
  if (detailTools) vm.runInContext(source.slice(source.indexOf('    const bookConversionCache'), source.indexOf('    function renderBookDetail(item)')), context);
  if (insightsTools) {
    vm.runInContext('let storageScanStatus = "";', context);
    vm.runInContext(source.slice(source.indexOf('    let insightsData = null;'), source.indexOf('    on("#storagePanel", "change"')), context);
    vm.runInContext(source.slice(source.indexOf('    function insightsFolderScope('), source.indexOf('    async function renderStorageFolders()')), context);
  }
  context.input = items;
  context.progress = progress;
  vm.runInContext('items = input; for (const p of progress) progressByID.set(p.id, p); rebuildCopyGroups();', context);
  const evaluate = expression => JSON.parse(JSON.stringify(vm.runInContext(expression, context)));
  evaluate.async = expression => vm.runInContext(expression, context);
  evaluate.context = context;
  evaluate.setTime = value => { fakeNow = value; };
  evaluate.preference = key => preferences.get(key) ?? null;
  return evaluate;
}

const movie = (id, year, extra = {}) => ({ id, title: 'The Thing', kind: 'movie', year, format: 'mkv', ...extra });
const librarySource = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
const libraryHTML = fs.readFileSync(`${__dirname}/library.html`, 'utf8');
const libraryCSS = fs.readFileSync(`${__dirname}/library.css`, 'utf8');

function presentationClient(platform = 'standard', readyState = 4) {
  const node = () => ({ listeners: {}, attributes: {}, dataset: {}, hidden: false,
    style: { removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; },
    hasAttribute() { return false; }, prepend() {}, getBoundingClientRect() { return { left: 0, top: 0, width: 390, height: 300 }; } });
  const host = node(), video = node(), button = node(), toolbar = node(), status = node();
  const views = ['fullscreen', 'floating', 'pip', 'dock'].map(view => ({ ...node(), dataset: { view } }));
  const handle = node(), resize = node(), calls = [];
  toolbar.querySelector = selector => selector === '.np-view-status' ? status : selector === '.np-move' ? handle : selector === '.np-resize' ? resize : views[2];
  toolbar.querySelectorAll = () => views;
  video.readyState = readyState; video.src = '/movie/index.m3u8'; video.currentTime = 42;
  const document = { listeners: {}, body: { classList: { toggle() {} } },
    querySelector: selector => ({ '#nowPlaying': host, '#npMedia': video, '#npPictureInPicture': button, '#detail': { close() {} } })[selector] || null,
    createElement: () => toolbar, addEventListener(name, fn) { this.listeners[name] = fn; } };
  if (platform === 'webkit') {
    video.webkitDisplayingFullscreen = true;
    video.webkitSupportsPresentationMode = () => true;
    video.webkitExitFullscreen = () => { calls.push('exitFullscreen'); video.webkitDisplayingFullscreen = false; };
    video.webkitSetPresentationMode = mode => {
      calls.push(mode); video.webkitPresentationMode = mode; video.webkitDisplayingFullscreen = false;
      video.listeners.webkitpresentationmodechanged?.();
    };
  } else if (platform !== 'unsupported') {
    document.pictureInPictureEnabled = true;
    video.requestPictureInPicture = () => {
      calls.push('enter');
      if (platform === 'denied') return Promise.reject(new Error('NotAllowedError'));
      document.pictureInPictureElement = video; video.listeners.enterpictureinpicture?.(); return Promise.resolve({});
    };
    document.exitPictureInPicture = () => {
      calls.push('exit'); document.pictureInPictureElement = null; video.listeners.leavepictureinpicture?.(); return Promise.resolve();
    };
  }
  const window = { addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(`${__dirname}/video-presentation.js`, 'utf8'), {
    document, window, localStorage: { getItem: () => 'dock' }, innerWidth: 390, innerHeight: 844,
  });
  return { controller: window.SonderVideoPresentation, video, button, status, calls, host };
}

test('dedicated PiP button enters and returns without restarting video', async () => {
  assert.match(libraryHTML, /id="npPictureInPicture"[^>]*aria-label="Open picture in picture"/);
  const p = presentationClient();
  p.controller.start('video');
  assert.equal(p.button.hidden, false);
  assert.equal(p.button.disabled, false);
  p.button.listeners.click(); await Promise.resolve();
  assert.deepEqual(p.calls, ['enter']);
  assert.equal(p.button.attributes['aria-pressed'], 'true');
  p.button.listeners.click(); await Promise.resolve();
  assert.deepEqual(p.calls, ['enter', 'exit']);
  assert.equal(p.button.attributes['aria-pressed'], 'false');
  assert.equal(p.video.src, '/movie/index.m3u8');
  assert.equal(p.video.currentTime, 42);
  p.controller.start('audio');
  assert.equal(p.button.hidden, true);
});

test('each genre label is classified once however many titles carry it', () => {
  const c = catalog(Array.from({ length: 50 }, (_, n) =>
    movie(`m${n}`, 1950 + n, { genres: ['Physics', n % 2 ? 'Judith Butler' : 'physics'] })));
  c('var tried = 0; { const science = GENRE_CATEGORIES.find(g => g.key === "science"); ' +
    'science.patterns.unshift({ test() { tried++; return false; } }); } 0');
  assert.deepEqual(c('[...genreCategoryCounts()].sort()'), [['people', 25], ['science', 50]]);
  assert.equal(c('tried'), 2);
  assert.equal(c('genreCategoryFor("PHYSICS")'), 'science');
});

test('Safari enters native PiP directly from fullscreen during the tap', () => {
  const p = presentationClient('webkit');
  p.controller.start('video');
  p.calls.length = 0;
  p.video.webkitDisplayingFullscreen = true;
  p.button.listeners.click();
  assert.equal(p.calls[0], 'picture-in-picture');
  assert.equal(p.button.attributes['aria-pressed'], 'true');
  p.button.listeners.click();
  assert.equal(p.calls[1], 'inline');
  assert.equal(p.button.attributes['aria-pressed'], 'false');
});

test('PiP waits for a fresh tap after metadata and reports native rejection', async () => {
  const p = presentationClient('standard', 0);
  p.controller.start('video');
  assert.equal(p.button.disabled, true);
  p.controller.present('pip');
  p.video.readyState = 4; p.video.listeners.loadedmetadata();
  assert.deepEqual(p.calls, []);
  assert.equal(p.button.disabled, false);
  const denied = presentationClient('denied');
  denied.controller.start('video'); denied.button.listeners.click(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(denied.button.attributes['aria-pressed'], 'false');
  assert.match(denied.status.textContent, /could not open/);
  const unavailable = presentationClient('unsupported'); unavailable.controller.start('video');
  assert.equal(unavailable.button.disabled, true);
});

test('iPhone playback chooses HLS even when the MIME probe returns empty', () => {
  const get = catalog([movie('phone', 1999)]);
  get(`navigator.userAgent='Mozilla/5.0 (iPhone) AppleWebKit Safari/604.1'; $("#npMedia").canPlayType=()=>''; true`);
  assert.equal(get('nativeHLSAvailable()'), true);
  assert.match(get('transcodedVideoURL(items[0],285.18)'), /delivery=hls&playback=.+&generation=1&ss=285\.180/);
  get(`preparedVideos.set('phone','/stream/phone/vod/cache/index.m3u8'); true`);
  assert.equal(get('playbackPlan(items[0]).url'), '/stream/phone/vod/cache/index.m3u8');
});

test('video startup shows buffering until decoded playback starts', () => {
  const get = catalog([movie('phone', 1999)]);
  get(`nowPlayingItem=items[0];nowPlayingMode='video';const v=$("#npMedia");v.paused=false;v.readyState=1;v.src='/movie/index.m3u8';requestPlayback(v);v.listeners.play();true`);
  assert.equal(get('$("#npStatus").textContent'), 'Starting video…');
  assert.equal(get('$("#npPlayPause").attributes["aria-label"]'), 'Pause loading video');
  get(`$("#npMedia").readyState=4;$("#npMedia").listeners.playing();true`);
  assert.equal(get('$("#npStatus").textContent'), '');
  assert.equal(get('$("#npPlayPause").attributes["aria-label"]'), 'Pause');
  get(`$("#npMedia").readyState=2;$("#npMedia").listeners.waiting();true`);
  assert.equal(get('$("#npStatus").textContent'), 'Buffering video…');
});

test('library shows its version and keeps audiobook layout in Settings', () => {
  assert.match(libraryHTML, /id="appVersion"/);
  assert.match(libraryHTML, /id="audiobookLayoutSel"/);
  assert.doesNotMatch(libraryHTML, /header-book-link/);
  assert.match(libraryHTML, /<button id="inviteHeaderBtn"[^>]*hidden>[\s\S]*?<svg/);
  assert.doesNotMatch(libraryHTML, /id="layoutBadge"|class="layout-badge"/);
  assert.doesNotMatch(libraryHTML, /data-tab="lists"/);
  assert.match(libraryHTML, /id="movieCatalog" class="catalog-layout detail-collapsed"/);
  assert.match(libraryHTML, /id="movieDetailToggle"[^>]+aria-expanded="false">Expand/);
  assert.match(libraryHTML, /id="bookAreaNav"[^>]*aria-label="Book library views"[\s\S]*?data-book-view="library"[\s\S]*?data-book-view="lists"/);
  assert.match(libraryHTML, /id="listActionStatus"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(libraryHTML, /id="pager"[\s\S]*id="listsPanel"/);
  assert.doesNotMatch(libraryHTML, /id="audiobookPlayerLink"/);
  assert.match(librarySource, /body\.audiobookLayout = document\.querySelector\("#audiobookLayoutSel"\)\.value/);
  assert.match(librarySource, /activeTab === "audiobooks" \? "Audiobook lists"/);
  assert.match(librarySource, /else if \(listsPageOpen\) parts\.push\("lists"\)/);
});

test('All is optional in Settings and Storage/Optimize are Settings destinations', () => {
  assert.match(libraryHTML, /data-tab="all"[^>]*hidden/);
  assert.doesNotMatch(libraryHTML.slice(0, libraryHTML.indexOf('<input type="search" id="q"')), /data-tab="storage"|data-tab="optimize"/);
  assert.match(libraryHTML, /id="settingsBtn"[^>]*>[\s\S]*?<svg/);
  assert.match(libraryHTML, /id="showAllLibraryTab"/);
  assert.match(libraryHTML, /data-settings-tab="storage"/);
  assert.match(libraryHTML, /data-settings-tab="optimize"/);
  assert.match(librarySource, /let showAllLibraryTab = false/);
  assert.match(librarySource, /body\.showAllLibraryTab = document\.querySelector\("#showAllLibraryTab"\)\.checked/);
  assert.match(librarySource, /showAllLibraryTab = data\.serverSettings\?\.showAllLibraryTab === true/);
});

test('bookmarks live under the profile and default to oldest-first with sortable manual order', () => {
  assert.match(libraryHTML, /id="profileBtn"[^>]*aria-label="Profile"/);
  assert.match(libraryHTML, /id="profileMenu"[\s\S]*id="profileBookmarksBtn"[\s\S]*id="profileBookmarkCount"/);
  assert.match(libraryHTML, /id="bookmarksPanel"[\s\S]*id="bookmarksSort"[\s\S]*value="oldest"/);
  assert.match(libraryHTML, /<option value="manual">Manual order<\/option>/);
  assert.match(librarySource, /function selectBookmarksPage\(\)/);
  assert.match(librarySource, /requestedTab === "bookmarks" \? requestedTab/);
  assert.match(librarySource, /data-action="toggle-reading-queue"[\s\S]{0,230}\+ Bookmark for later/);
  assert.match(librarySource, /data-action="move-reading-queue"/);

  const get = catalog([]);
  const entries = [
    { id: 'third', index: 2, queuedAt: '2026-04-04T10:00:00Z', item: { title: 'Zulu', author: 'Amy' } },
    { id: 'first', index: 0, queuedAt: '2026-04-01T10:00:00Z', item: { title: 'Alpha', author: 'Zoe' } },
    { id: 'second', index: 1, queuedAt: '2026-04-01T10:00:00Z', item: { title: 'Beta', author: 'Amy' } },
  ];
  get(`bookmarkTestEntries = ${JSON.stringify(entries)}`);
  assert.deepEqual(get('sortBookmarkEntries(bookmarkTestEntries, "oldest").map(entry => entry.id)'), ['first', 'second', 'third']);
  assert.deepEqual(get('sortBookmarkEntries(bookmarkTestEntries, "newest").map(entry => entry.id)'), ['third', 'second', 'first']);
  assert.deepEqual(get('sortBookmarkEntries(bookmarkTestEntries, "title").map(entry => entry.id)'), ['first', 'second', 'third']);
  assert.deepEqual(get('sortBookmarkEntries(bookmarkTestEntries, "author").map(entry => entry.id)'), ['second', 'third', 'first']);
  assert.deepEqual(get('sortBookmarkEntries(bookmarkTestEntries, "manual").map(entry => entry.id)'), ['first', 'second', 'third']);
});

test('series metadata shows reliable previous and next books in numeric order', () => {
  const books = [
    { id:'third', title:'Record of a Spaceborn Few', kind:'audiobook', author:'Becky Chambers', series:'Wayfarers', seriesNumber:3 },
    { id:'first', title:'The Long Way to a Small, Angry Planet', kind:'audiobook', author:'Becky Chambers', series:'Wayfarers', seriesNumber:1 },
    { id:'second', title:'A Closed and Common Orbit', kind:'audiobook', author:'Becky Chambers', series:'Wayfarers', seriesNumber:2 },
  ];
  const get = catalog(books);
  const context = get(`(() => {
    const series = resolveBookSeries(items.find(book => book.id === "second"), items, [])[0];
    return {name:series.name, mode:series.mode, ordered:series.ordered, position:series.position,
      index:series.index, count:series.count, previous:series.previous.title, next:series.next.title};
  })()`);
  assert.deepEqual(context, {
    name:'Wayfarers', mode:'metadata', ordered:true, position:'2', index:1, count:3,
    previous:'The Long Way to a Small, Angry Planet', next:'Record of a Spaceborn Few',
  });
});

test('a list tagged series supplies manual order when book metadata is missing', () => {
  const books = [
    { id:'one', title:'Zulu Volume', kind:'audiobook', author:'Series Author' },
    { id:'two', title:'Alpha Volume', kind:'audiobook', author:'Series Author' },
    { id:'three', title:'Middle Volume', kind:'audiobook', author:'Series Author' },
  ];
  const get = catalog(books);
  const list = {
    id:'manual-series', name:'Manual Saga', tags:['Series'], itemIDs:['one','two','three'],
    items:[books[0], books[1], books[2]].map(item => ({ item, tags:[] })),
  };
  get(`lists = ${JSON.stringify([list])}`);
  const context = get(`(() => {
    const series = resolveBookSeries(items[1], items, lists)[0];
    return {name:series.name, mode:series.mode, position:series.position, count:series.count,
      previous:series.previous.title, next:series.next.title};
  })()`);
  assert.deepEqual(context, {
    name:'Manual Saga', mode:'list', position:2, count:3,
    previous:'Zulu Volume', next:'Middle Volume',
  });
});

test('series metadata does not invent reading order when positions are incomplete', () => {
  const get = catalog([
    { id:'a', title:'A', kind:'audiobook', series:'Unnumbered Saga' },
    { id:'b', title:'B', kind:'audiobook', series:'Unnumbered Saga' },
  ]);
  const context = get(`(() => {
    const series = resolveBookSeries(items[0], items, [])[0];
    return {ordered:series.ordered, previous:series.previous, next:series.next, count:series.count};
  })()`);
  assert.deepEqual(context, { ordered:false, previous:null, next:null, count:2 });
  assert.match(librarySource, /data-action="open-series-lists"/);
  assert.match(librarySource, /data-action="toggle-series-list"/);
  assert.match(librarySource, /newListSeries"\)\?\.checked/);
  assert.equal(get('isSeriesList({ tags: ["recommended", "SERIES"] })'), true);
  assert.equal(get('isSeriesList({ tags: ["recommended"] })'), false);
  assert.match(libraryHTML, /id="newListSeries" type="checkbox"/);
  assert.match(libraryCSS, /\.book-series-neighbors\s*\{/);
});

test('book cards show a compact bookmark overlay that fills when queued', () => {
  assert.match(libraryCSS, /\.card-bookmark\s*\{[^}]*right:7px; bottom:7px;/s);
  const get = catalog([]);
  const audiobook = get('cardHTML({ id: "audio-1", title: "The Hobbit", kind: "audiobook" })');
  assert.match(audiobook, /class="book-card-wrap"/);
  assert.match(audiobook, /class="card-bookmark" data-action="toggle-reading-queue" data-id="audio-1"/);
  assert.match(audiobook, /aria-label="Bookmark The Hobbit"/);
  assert.match(audiobook, /stroke-width="1.5"/);
  assert.match(audiobook, /class="card" data-id="audio-1" data-action="open-detail"/);

  get('readingState.queue = ["audio-1"]');
  const bookmarked = get('cardHTML({ id: "audio-1", title: "The Hobbit", kind: "audiobook" })');
  assert.match(bookmarked, /aria-pressed="true"/);
  assert.match(bookmarked, /fill="currentColor"/);
  assert.match(bookmarked, /Remove The Hobbit from bookmarks/);

  const ebook = get('cardHTML({ id: "ebook-1", title: "Dune", kind: "ebook" })');
  assert.match(ebook, /data-id="ebook-1"/);
  assert.match(ebook, /class="card-bookmark"/);
  const movieCard = get('cardHTML({ id: "movie-1", title: "Arrival", kind: "movie" })');
  assert.doesNotMatch(movieCard, /card-bookmark|book-card-wrap/);
});

test('book list entries offer the same quick bookmark action as catalog cards', () => {
  const get = catalog([]);
  const source = librarySource.slice(librarySource.indexOf('function renderLists()'));
  const audiobook = get('listEntryBookmarkHTML({ id: "audio-1", title: "The Hobbit", kind: "audiobook" })');
  assert.match(source, /listEntryBookmarkHTML\(item\)/);
  assert.match(audiobook, /class="card-bookmark list-entry-bookmark"/);
  assert.match(audiobook, /data-action="toggle-reading-queue" data-id="audio-1"/);
  assert.match(audiobook, /aria-label="Bookmark The Hobbit"/);

  get('readingState.queue = ["audio-1"]');
  const queued = get('listEntryBookmarkHTML({ id: "audio-1", title: "The Hobbit", kind: "audiobook" })');
  assert.match(queued, /aria-pressed="true"/);
  assert.match(queued, /Remove The Hobbit from bookmarks/);
  assert.match(queued, /fill="currentColor"/);
  assert.equal(get('listEntryBookmarkHTML({ id: "movie-1", title: "Arrival", kind: "movie" })'), '');
  assert.equal(get('listEntryBookmarkHTML({ id: "placeholder", title: "Missing", kind: "audiobook", isPlaceholder: true })'), '');
  assert.match(libraryCSS, /\.list-entry-bookmark\s*\{[^}]*width:32px; height:32px;/);
});

test('the book lists page offers one honest 100-title follow queue', () => {
  const get = catalog([]);
  assert.equal(get('TOP_100_BOOKS.length'), 100);
  assert.deepEqual(
    get('RECOMMENDED_LISTS.filter(list => list.titles.length === 100).map(list => list.name)'),
    ['Sonder Top 100 Books to Read or Listen To'],
  );
  assert.match(librarySource, /Following saves an ordered queue in Sonder/);
  assert.match(librarySource, /curatedKindsInPool\(recommendation\)/);
  assert.deepEqual(get('curatedKindsInPool(CURATED_LISTS.find(list => list.entries.length === 100), ["audiobook"])'), ['audiobook']);
  assert.equal(
    get('recommendationForSavedList({ name: "legacy list", tags: ["recommended", "curated"], items: Array.from({ length: 67 }, (_, i) => ({ id: String(i), item: { kind: "audiobook" } })) }).name'),
    'Sonder Top 100 Books to Read or Listen To',
  );
  assert.equal(get('isLegacyTop100List({ tags: ["recommended", "curated"], items: Array.from({ length: 25 }, () => ({ item: { kind: "movie" } })) })'), false);
});

test('TM Sonder brand copies the signed-in personal invite link on hold', () => {
  assert.match(libraryHTML, /id="brandInviteShare"[^>]*aria-label="Copy your personal invite link"[^>]*title="Press and hold to copy your invite link"/);
  assert.match(libraryHTML, /id="brandInviteToast"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(librarySource, /const BRAND_INVITE_HOLD_MS = 650;/);
  assert.match(librarySource, /brandInviteButton\.addEventListener\("pointerdown"/);
  assert.match(librarySource, /async function copyBrandInviteLink\(\)/);
  assert.match(librarySource, /await loadInviteInfo\(\);[\s\S]*?document\.querySelector\("#headerInviteLink"\)\.value/);
  assert.match(librarySource, /inviteURL\.searchParams\.set\("ref", payload\.inviteCode\)/);
});

test('invite clipboard helper uses the async API and falls back if it is denied', async () => {
  const helperStart = librarySource.indexOf('    async function writeTextToClipboard(value)');
  const helperEnd = librarySource.indexOf('\n    async function copyBrandInviteLink()', helperStart);
  assert.notEqual(helperStart, -1);
  assert.notEqual(helperEnd, -1);
  const helper = librarySource.slice(helperStart, helperEnd);
  const inviteURL = 'https://stoverparc.org:8096/account/signup?ref=invite-example';

  let clipboardValue = '';
  const asyncContext = vm.createContext({
    navigator: { clipboard: { writeText: async value => { clipboardValue = value; } } },
    document: {},
  });
  await vm.runInContext(`${helper}\nwriteTextToClipboard(${JSON.stringify(inviteURL)})`, asyncContext);
  assert.equal(clipboardValue, inviteURL);

  let fallbackValue = '';
  const textarea = {
    value: '', style: {}, setAttribute() {}, focus() {}, select() {}, remove() {},
  };
  const fallbackContext = vm.createContext({
    navigator: { clipboard: { writeText: async () => { throw new Error('permission denied'); } } },
    document: {
      activeElement: null,
      body: { appendChild() {} },
      createElement: () => textarea,
      execCommand: command => {
        assert.equal(command, 'copy');
        fallbackValue = textarea.value;
        return true;
      },
    },
  });
  await vm.runInContext(`${helper}\nwriteTextToClipboard(${JSON.stringify(inviteURL)})`, fallbackContext);
  assert.equal(fallbackValue, inviteURL);
});

test('rail cards keep a fixed width even when titles are long', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  assert.match(css, /\.grid\.rail-mode \.card\s*\{[^}]*flex:0 0 165px;[^}]*min-width:0;/);
  assert.match(css, /\.card\s*\{\s*min-width:0;/);
});

test('Rails replaces the fallback grid and exposes complete content shelves', () => {
  assert.match(librarySource, /data-action="browse-tab"/);
  assert.match(librarySource, /data-action="expand-library-shelf"/);
  assert.match(librarySource, /\$\("#grid"\)\.hidden = true;/);
});

test('playback plan plays audio inline and transcodes unsupported video', () => {
  const get = catalog([
    { id: 'm4b', kind: 'audiobook', format: 'm4b' },
    { id: 'mp3', kind: 'audiobook', format: 'mp3' },
    { id: 'mp4', kind: 'movie', format: 'mp4' },
    { id: 'mkv', kind: 'movie', format: 'mkv' },
    { id: 'epub', kind: 'ebook', format: 'epub' },
  ]);
  // Audiobooks play inline: .m4b is MP4/AAC, not a special case.
  assert.deepEqual(get("playbackPlan(items[0])"), { mode: 'audio', url: '/stream/m4b' });
  assert.deepEqual(get("playbackPlan(items[1])"), { mode: 'audio', url: '/stream/mp3' });
  // Browser-safe video streams directly...
  assert.deepEqual(get("playbackPlan(items[2])"), { mode: 'video', url: '/stream/mp4' });
  // ...while containers browsers cannot decode fall back to the server transcode.
  assert.deepEqual(get("playbackPlan(items[3])"), { mode: 'video', url: '/stream/mkv?transcode=1' });
  // Books are not streamable.
  assert.equal(get("playbackPlan(items[4])"), null);
});

test('book history reports calendar span, active listening time, and effective speed', () => {
  const get = catalog([{ id: 'audio', title: 'A Book', kind: 'audiobook', format: 'm4b' }]);
  const html = get(`readHistoryHTML({reads:[{
    startedAt:'2026-09-24T12:00:00.000Z', completedAt:'2026-09-27T15:00:00.000Z',
    activeSeconds:3600, mediaSeconds:4500, sessions:[]
  }]})`);
  assert.match(html, /Finished in 3d 3h/);
  assert.match(html, /1h listening/);
  assert.match(html, /1\.25× average speed/);
  assert.match(librarySource, /data-action="toggle-reading-queue"/);
  assert.match(librarySource, /data-action="toggle-book-like"/);
  assert.match(librarySource, /data-action="share-book"/);
  assert.match(librarySource, /\/api\/reading\/queue\/reorder/);
  assert.match(librarySource, /PENDING_PROGRESS_KEY/);
  assert.equal(get(`serverCheckpointIsCurrent(null,{updatedAt:'2026-09-27T12:00:00Z'})`), false);
  assert.equal(get(`serverCheckpointIsCurrent({updatedAt:'2026-09-27T12:00:01Z'},{updatedAt:'2026-09-27T12:00:00Z'})`), true);
});

test('listening time counts active playback and does not count seeks as heard media', () => {
  const get = catalog([{ id: 'audio', title: 'A Book', kind: 'audiobook', format: 'm4b' }]);
  get(`npReadSession={itemID:'audio',sessionID:'session',activeSeconds:0,mediaSeconds:0,lastWall:1000,lastPosition:10,closed:false}; const media=$("#npMedia"); media.paused=false; media.currentTime=12; media.playbackRate=1.5`);
  get.setTime(3000);
  assert.deepEqual(get(`(sampleReadTime(),[npReadSession.activeSeconds,npReadSession.mediaSeconds])`), [2, 2]);
  get.setTime(4000);
  assert.deepEqual(get(`($("#npMedia").currentTime=100,sampleReadTime(),[npReadSession.activeSeconds,npReadSession.mediaSeconds])`), [3, 2]);
});

test('empty media tabs are omitted from the populated navigation set', () => {
  const get = catalog([
    movie('movie', 2024),
    { id: 'book', title: 'Book', kind: 'ebook', format: 'epub' },
    { id: 'placeholder', title: 'Missing', kind: 'documentary', isPlaceholder: true },
  ]);
  assert.deepEqual(
    get('Array.from(populatedLibraryTabs(items)).sort()'),
    ['all', 'books', 'movies', 'optimize', 'storage'],
  );
});

test('movie Rails shelves prioritize in-progress titles and keep catalog groups', () => {
  const get = catalog([
    movie('started', 2020, { title: 'Started', durationSeconds: 3600 }),
    movie('fresh', 2024, { title: 'Fresh', durationSeconds: 5400 }),
    movie('epic', 2021, { title: 'Epic', durationSeconds: 9000 }),
    movie('quick', 2022, { title: 'Quick', durationSeconds: 1800 }),
  ], [{ id: 'started', seconds: 120, duration: 3600, updatedAt: '2026-09-24T12:00:00Z' }]);
  assert.deepEqual(get('movieShelfGroups(items).continueWatching.map(i => i.id)'), ['started']);
  assert.equal(get('movieSpotlight(items).id'), 'started');
  assert.deepEqual(get('movieShelfGroups(items).featured.map(i => i.id)'), ['fresh', 'quick', 'epic']);
  assert.deepEqual(get('movieShelfGroups(items).quick.map(i => i.id)'), ['started', 'fresh', 'quick']);
  assert.deepEqual(get('movieShelfGroups(items).long.map(i => i.id)'), ['epic']);
});

test('movie detail starts collapsed and opens when a title is selected', () => {
  assert.match(librarySource, /let movieDetailCollapsed = true;/);
  assert.match(librarySource, /selectedMovieID = id;\n\s+movieDetailCollapsed = false;/);
});

test('quality copies group, while remakes and split parts stay distinct', () => {
  const get = catalog([
    movie('hd', 1982, { probedHeight: 1080 }), movie('uhd', 1982, { probedHeight: 2160 }),
    movie('remake', 2011), movie('part1', 1982, { splitPart: '1' }), movie('part2', 1982, { splitPart: '2' }),
  ]);
  assert.equal(get('copyGroups.size'), 4);
  assert.deepEqual(get('copiesOf(items[0]).map(i => i.id)'), ['uhd', 'hd']);
});

test('movie cards do not show a copy-count overlay', () => {
  const get = catalog([
    movie('hd', 1982, { probedHeight: 1080 }), movie('uhd', 1982, { probedHeight: 2160 }),
  ]);
  assert.doesNotMatch(get('cardHTML(items[0])'), /VERSIONS/);
});

test('codec suffixes do not create a second movie card', () => {
  const get = catalog([
    { id: 'blade-runner', title: 'Blade Runner', year: 2049, kind: 'movie', probedHeight: 800, format: 'mkv' },
    { id: 'blade-runner-xvid', title: 'Blade Runner XviD', year: 2049, kind: 'movie', format: 'mkv' },
  ]);
  assert.equal(get('copyGroups.size'), 1);
  assert.deepEqual(get('copiesOf(items[0]).map(i => i.id)'), ['blade-runner', 'blade-runner-xvid']);
});

test('shared movie metadata IDs join alternate titles and release labels', () => {
  const get = catalog([
    { id: 'tagged', title: 'The Matrix', year: 1999, kind: 'movie', metadataIDSource: 'imdb', metadataID: 'tt0133093' },
    { id: 'renamed', title: 'Matrix XviD', year: 1999, kind: 'movie', metadataIDSource: 'imdb', metadataID: 'TT0133093' },
  ]);
  assert.equal(get('copyGroups.size'), 1);
  assert.equal(get('copiesOf(items[0]).length'), 2);
});

test('sequel numbers, split parts, and comparison extras stay separate', () => {
  const get = catalog([
    { id: 'predator', title: 'Predator', year: 1987, kind: 'movie' },
    { id: 'predator-2', title: 'Predator 2', year: 1987, kind: 'movie' },
    { id: 'merlin-1', title: 'Merlin Part I', year: 1998, kind: 'movie' },
    { id: 'merlin-2', title: 'Merlin Part II', year: 1998, kind: 'movie' },
    { id: 'parade', title: 'Storyboard Comparisons - The Parade Scene', kind: 'movie' },
    { id: 'ruins', title: 'Storyboard Comparisons - The Ruins Scene', kind: 'movie' },
  ]);
  assert.equal(get('copyGroups.size'), 6);
});

test('resume position takes priority over resolution', () => {
  const get = catalog([movie('hd', 1982, { probedHeight: 1080 }), movie('uhd', 1982, { probedHeight: 2160 })],
    [{ id: 'hd', seconds: 100, duration: 1000 }]);
  assert.equal(get('copiesOf(items[0])[0].id'), 'hd');
});

test('TV groups by show and episode, with one episode per quality set', () => {
  const episode = (id, showTitle, episodeNumber, probedHeight) => ({ id, kind: 'tvShow', title: 'Pilot', showTitle, seasonNumber: 1, episodeNumber, probedHeight });
  const get = catalog([episode('a', 'Show A', 1, 720), episode('b', 'Show A', 1, 1080), episode('c', 'Show B', 1, 1080), episode('d', 'Show A', 2, 720)]);
  assert.equal(get('copyGroups.size'), 3);
  assert.deepEqual(get('buildShowGroups().map(s => [...s.seasons.values()].flat().map(e => e.id))'), [['b', 'd'], ['c']]);
});

test('fuzzy matching cannot merge different release years', () => {
  const get = catalog([movie('a', 1982, { title: 'Long Movie Name' }), movie('b', 2011, { title: 'Long Movie Names' })]);
  assert.equal(get('copyGroups.size'), 2);
});

test('All page has one show card, never a card for each episode', () => {
 const get = catalog([1,2,3].map(n => ({id:String(n),title:'Jack '+n,kind:'tvShow',showTitle:'Samurai Jack',seasonNumber:n,episodeNumber:1})));
 assert.deepEqual(get('mainPageEntries(items).map(i => i.title)'), ['Samurai Jack']);
 assert.equal(get('mainPageEntries(items)[0].show.seasons.size'), 3);
});

test('folder identity collapses show aliases but retains mixed-show episodes', () => {
 const episode = (id,showTitle) => ({id,kind:'tvShow',title:'Pilot',showTitle,showGroupID:'folder-jack',showGroupTitle:'Samurai Jack (2001)',seasonNumber:1,episodeNumber:1});
 const get=catalog([episode('a','Samurai Jack'),episode('b','Samurai Jack (2001)'),episode('c','SamuraiChamploo')]);
 assert.equal(get('buildShowGroups().length'),1);
 assert.equal(get('buildShowGroups()[0].seasons.get(1).length'),2);
 assert.equal(get('copiesOf(items[0]).length'),2);
 assert.equal(get('copiesOf(items[2]).length'),1);
});

test('unknown episode numbers never merge same-title files across shows', () => {
 const get=catalog(['a','b'].map(id=>({id,kind:'tvShow',title:'Extras',showTitle:'Show '+id,showGroupID:id})));
 assert.equal(get('copyGroups.size'),2);
 assert.equal(get('buildShowGroups().length'),2);
});

test('TV show cards honor the visible episode filter and search episode metadata', () => {
 const get = catalog([
   {id:'a',kind:'tvShow',title:'Pilot',subtitle:'Alpha - S01E01',showTitle:'Alpha',showGroupID:'alpha',showGroupTitle:'Alpha',seasonNumber:1,episodeNumber:1},
   {id:'b',kind:'tvShow',title:'The Finale',subtitle:'Beta - S01E01',showTitle:'Beta',showGroupID:'beta',showGroupTitle:'Beta',seasonNumber:1,episodeNumber:1},
 ]);
 assert.deepEqual(get('buildShowGroups(new Set(["a"])).map(s => s.name)'), ['Alpha']);
 assert.match(get('buildShowGroups().find(s => s.name === "Beta").searchText'), /Finale/);
});

test('show cards use show-folder art and season cards use season art', () => {
  // The extras episode sorts first, so the legacy first-poster rule would
  // show extras art on the show card. Server-stamped show/season URLs win.
  const ep = (id, seasonNumber, episodeNumber, extra) => ({ id, kind: 'tvShow', title: 'Ep ' + id,
    showTitle: 'Show', showGroupID: 'g', showGroupTitle: 'Show',
    seasonNumber, episodeNumber, posterURL: '/artwork/poster/' + id, ...extra });
  const get = catalog([
    ep('x', 2, 1, { posterURL: '/artwork/poster/x', showPosterURL: '/artwork/poster/s1', seasonPosterURL: '/artwork/poster/s2' }),
    ep('s2', 2, 2, { posterURL: '/artwork/poster/s2', showPosterURL: '/artwork/poster/s1', seasonPosterURL: '/artwork/poster/s2' }),
    ep('s1', 1, 1, { posterURL: '/artwork/poster/s1', showPosterURL: '/artwork/poster/s1', seasonPosterURL: '/artwork/poster/s1' }),
  ]);
  assert.equal(get('buildShowGroups()[0].posterItem.id'), 'x');
  assert.equal(get('buildShowGroups()[0].artURL'), '/artwork/poster/s1');
  assert.equal(get('buildShowGroups()[0].seasonArt.get(1)'), '/artwork/poster/s1');
  assert.equal(get('buildShowGroups()[0].seasonArt.get(2)'), '/artwork/poster/s2');
});

test('show cards fall back to episode art without stamped URLs', () => {
  const get = catalog([{ id: 'a', kind: 'tvShow', title: 'Pilot', showTitle: 'Show',
    showGroupID: 'g', showGroupTitle: 'Show', seasonNumber: 1, episodeNumber: 1,
    posterURL: '/artwork/poster/a' }]);
  assert.equal(get('buildShowGroups()[0].artURL'), '/artwork/poster/a');
  assert.equal(get('buildShowGroups()[0].seasonArt.get(1)'), '/artwork/poster/a');
});

test('packed episode duplicate suffix groups only with same-season sibling', () => {
 const ep=(id,title,seasonNumber)=>({id,title,seasonNumber,kind:'tvShow',showTitle:'Jack',showGroupID:'jack'});
 const get=catalog([ep('a','102 - Jack',1),ep('b','102 - Jack-1',1),ep('c','102 - Jack-1',2),ep('d','103 - Different-1',1)]);
 assert.equal(get('copyGroups.size'),3);
 assert.equal(get('copiesOf(items[0]).length'),2);
 assert.equal(get('copiesOf(items[2]).length'),1);
});

// Facet rendering needs just enough DOM to hold innerHTML; `$` reads the
// `document` global lazily, so it can be injected after the script runs.
function facetHarness(items, state = '') {

  const source = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  const nodes = new Map();
  const node = key => {
    if (!nodes.has(key)) {
      nodes.set(key, {
        innerHTML: '', textContent: '', hidden: false, value: '', placeholder: '',
        classList: { toggle() {}, remove() {}, add() {}, contains: () => false },
        querySelector: () => null, focus() {}, setAttribute() {},
      });
    }
    return nodes.get(key);
  };
  const context = vm.createContext({ window: { Sonder: { escapeHTML: s => String(s) } } });
  vm.runInContext(source.slice(0, source.indexOf('    function seasonLabel')), context);
  context.document = { querySelector: node, body: { classList: { contains: () => false } } };
  context.input = items;
  vm.runInContext(`items = input; activeTab = "all"; ${state} renderFacets();`, context);
  const html = () => node('#metadataChips').innerHTML;
  return {
    node,
    chips: () => (html().match(/data-facet-value=/g) || []).length,
    categories: () => [...html().matchAll(/data-genre-category="([^"]+)"/g)].map(m => m[1]),
    html,
    footer: () => node('#chipsFooter').innerHTML,
    run: expression => vm.runInContext(expression, context),
  };
}

// 40 single-count subjects: over the collapse threshold, but stable to assert on.
const subjects = n => Array.from({ length: n }, (_, i) => ({
  id: `b${i}`, kind: 'ebook', title: `Book ${i}`, tags: [`subject ${i}`, 'open-library'],
}));

test('genres lead with super-categories, not one chip per subject', () => {
  const h = facetHarness(subjects(40));
  // Level 1 is navigation only: "All" plus one button per populated category.
  assert.equal(h.chips(), 1);
  assert.deepEqual(h.categories(), ['unsorted']);
  assert.match(h.html(), /data-genre-category="unsorted"[^>]*>Unsorted<span class="chip-count">40</,
    'category chip carries the number of titles it covers');
  assert.doesNotMatch(h.html(), /data-facet-value="subject 0"/);
});

test('opening a category lists its sub-genres, still collapsed', () => {
  const h = facetHarness(subjects(40));
  h.run('genreCategory = "unsorted"; renderFacets();');
  // "All" plus the 18 most-used sub-genres, the rest behind a footer toggle.
  assert.equal(h.chips(), 19);
  assert.match(h.html(), /data-genre-back/);
  assert.match(h.footer(), /\+22 more/);
  assert.equal(h.node('#chipsFooter').hidden, false);
  // Nothing lives in a category chip's worth of markup any more.
  assert.deepEqual(h.categories(), []);
});

test('expanding and searching reveal every facet value', () => {
  const h = facetHarness(subjects(40), 'genreCategory = "unsorted"; chipsExpanded = true;');
  assert.equal(h.chips(), 41);
  assert.match(h.footer(), /Show fewer/);
  // A search is never collapsed and never stays inside one category: hiding a
  // match would misreport the result.
  const searched = facetHarness(subjects(40), 'genreCategory = "unsorted"; facetQuery = "subject 3";');
  assert.equal(searched.chips(), 12); // "subject 3" plus "subject 30".."subject 39"
  assert.equal(searched.footer(), '');
  assert.match(searched.html(), /data-facet-value="subject 30"/);
});

test('a selected value stays visible when the list is collapsed', () => {
  const h = facetHarness(subjects(40), 'genreCategory = "unsorted"; selectedFacetValues = new Set(["subject 39"]);');
  assert.equal(h.chips(), 20); // 18 most-used + the selection + All
  assert.match(h.html(), /data-facet-value="subject 39"/);
  assert.match(h.html(), /class="chip selected"[^>]*data-facet-value="subject 39"/);
});

test('super-categories place the subjects this library actually has', () => {
  const h = facetHarness([]);
  const cases = {
    'science fiction': 'fiction',
    'history': 'history',
    'world war, 1939-1945': 'history',
    'psychology': 'psychology',
    'hinduism': 'philosophy',
    'political science': 'politics',
    'political science--philosophy': 'philosophy', // philosophy is checked first
    'capitalism': 'politics',
    'investments': 'business',
    'machine learning': 'science',
    'computer crimes': 'science',                 // override beats /crime/
    'cooking (codfish)': 'lifestyle',
    'examinations, questions, etc.': 'reference',
    'judith butler': 'people',
    'lacan, jacques, 1901-1981': 'people',
    '320/.01': 'unsorted',
    'ja71 .b88 2000': 'unsorted',
  };
  for (const [value, expected] of Object.entries(cases)) {
    assert.equal(h.run(`genreCategoryFor(${JSON.stringify(value)})`), expected, value);
  }
});

test('provider markers and people never render as genres', () => {
  const h = facetHarness([
    { id: 'a', kind: 'ebook', title: 'A', author: 'Frank Herbert', tags: ['wikipedia', 'open-library', 'Frank Herbert', 'desert'] },
    { id: 'b', kind: 'ebook', title: 'B', narrator: 'Someone Else', tags: ['audnexus', 'Someone Else', 'politics'] },
  ], 'activeFacet = "genres";');
  assert.doesNotMatch(h.html(), /wikipedia|open-library|audnexus/i);
  assert.doesNotMatch(h.html(), /Frank Herbert|Someone Else/);
  h.run('facetQuery = "desert"; renderFacets();');
  assert.match(h.html(), /data-facet-value="desert"/);
  h.run('facetQuery = "politics"; renderFacets();');
  assert.match(h.html(), /data-facet-value="politics"/);
  h.run('facetQuery = "frank"; renderFacets();');
  assert.doesNotMatch(h.html(), /data-facet-value="Frank Herbert"/);
});

test('show navigation displays seasons before episodes and encodes names once', () => {
  const source = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  const nodes = new Map();
  const node = key => { if (!nodes.has(key)) nodes.set(key, {}); return nodes.get(key); };
  const context = vm.createContext({
    window: { Sonder: { escapeHTML: s => s, formatTime: s => String(s) } },
    document: { querySelector: node },
    location: { hash: '' },
    history: { pushState: (_a, _b, hash) => node('hash').value = hash },
  });
  vm.runInContext(source.slice(0, source.indexOf('    window.addEventListener("popstate"')), context);
  vm.runInContext(`items = [{id:'a', kind:'tvShow', title:'Pilot', showTitle:'Law & Order', seasonNumber:1, episodeNumber:1}];
    rebuildCopyGroups(); openShow = 'Law & Order'; renderShowPage(); syncHash(true);`, context);
  assert.match(node('#grid').innerHTML, /open-season/);
  assert.equal(node('#seasonList').innerHTML, '');
  assert.equal(node('hash').value, '#all/show/Law%20%26%20Order');
  vm.runInContext('openSeason = 1; renderShowPage();', context);
  assert.equal(node('#grid').innerHTML, '');
  assert.match(node('#seasonList').innerHTML, /Pilot/);
});

// The curated shelves, the candidate pools, and the rails built from them all
// live above the list-form wiring, so one harness reaches the whole engine
// without dragging in the rest of the page.
function shelfHarness(items, state = '') {
  const source = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  const cut = source.indexOf('    on("#listCreateForm"');
  const context = vm.createContext({
    window: {
      Sonder: { api: v => v, escapeHTML: v => String(v ?? ''), formatTime: v => String(v) },
      addEventListener: () => {},
    },
    document: { querySelector: () => null, querySelectorAll: () => [] },
  });
  vm.runInContext(source.slice(0, cut), context);
  context.input = items;
  vm.runInContext(`items = input; lists = []; ${state} rebuildCopyGroups();`, context);
  return expression => JSON.parse(JSON.stringify(vm.runInContext(expression, context)));
}

const film = (title, year, extra = {}) => ({ id: `${title}-${year}`, title, year, kind: 'movie', format: 'mkv', ...extra });
const doc = (title, year) => ({ id: `doc-${title}`, title, year, kind: 'documentary', format: 'mkv' });
const episode = (id, showTitle, seasonNumber, episodeNumber) =>
  ({ id, kind: 'tvShow', title: `Episode ${episodeNumber}`, showTitle, showGroupTitle: showTitle, seasonNumber, episodeNumber });

test('a curated entry with a year resolves the right cut of a remade title', () => {
  const get = shelfHarness([film('The Thing', 1982), film('The Thing', 2011)]);
  // Same normalized title, two catalog entries: only the year separates them.
  assert.equal(get('candidateForEntry(parseCuratedEntry("The Thing (1982)"), ["movie"]).item.year'), 1982);
  assert.equal(get('candidateForEntry(parseCuratedEntry("The Thing (2011)"), ["movie"]).item.year'), 2011);
});

test('a year-less curated entry still matches, and a wrong year does not', () => {
  const get = shelfHarness([film('Dune', 1984), film('Fargo', 1996)]);
  // No year on the entry: fall back to whatever the catalog holds.
  assert.equal(get('candidateForEntry(parseCuratedEntry("Fargo"), ["movie"]).item.title'), 'Fargo');
  // A year the catalog genuinely does not hold is a miss, not a near miss.
  assert.equal(get('candidateForEntry(parseCuratedEntry("Fargo (1978)"), ["movie"])'), null);
  assert.equal(get('candidateForEntry(parseCuratedEntry("Blade Runner (1982)"), ["movie"])'), null);
});

test('a shelf only matches titles inside the kinds it declares', () => {
  const get = shelfHarness([doc('The Cove', 2009), film('The Thing', 1982)]);
  assert.equal(get('candidateForEntry(parseCuratedEntry("The Cove (2009)"), ["movie"])'), null);
  assert.equal(get('candidateForEntry(parseCuratedEntry("The Cove (2009)"), ["documentary"]).item.kind'), 'documentary');
  // Books and audiobooks still share one pool, as they always did.
  assert.deepEqual(get('listCandidateIndex(CURATED_KINDS.book).records.length'), 0);
  assert.equal(get('curatedListsForKinds(["movie"]).every(l => l.kinds.includes("movie"))'), true);
  assert.equal(get('curatedListsForKinds(["documentary"]).some(l => l.kinds.includes("ebook"))'), false);
});

test('TV shelves match show groups rather than individual episodes', () => {
  const get = shelfHarness([
    episode('a', 'The Wire', 1, 1), episode('b', 'The Wire', 1, 2), episode('c', 'The Wire', 2, 1),
    episode('d', 'Succession', 1, 1),
  ]);
  // Three episodes of one show are one candidate, and it knows its seasons.
  const records = get('listCandidateIndex(["tvShow"]).records');
  assert.equal(records.length, 2);
  const wire = records.find(r => r.title === 'The Wire');
  assert.equal(wire.show.name, 'The Wire');
  // All three Wire episodes hang off the one candidate, across two seasons.
  assert.deepEqual(
    get('[...listCandidateIndex(["tvShow"]).records.find(r => r.title === "The Wire").show.seasons.values()].flat().map(e => e.id).sort()'),
    ['a', 'b', 'c'],
  );
  // The show name is what a list entry names; the episode title is not.
  assert.equal(get('candidateForEntry(parseCuratedEntry("The Wire"), ["tvShow"]).show.id'), 'The Wire');
  assert.equal(get('candidateForEntry(parseCuratedEntry("Succession"), ["tvShow"]).show.id'), 'Succession');
});

test('a curated shelf becomes a rail only once the library covers enough of it', () => {
  const partial = shelfHarness([film('The Departed', 2006), film('No Country for Old Men', 2007)]);
  assert.equal(partial('curatedShelves(["movie"]).length'), 0, 'two of fifty is not a shelf worth browsing');

  const covered = shelfHarness([
    film('The Departed', 2006), film('No Country for Old Men', 2007), film('Slumdog Millionaire', 2008),
    film('The Hurt Locker', 2009), film("The King's Speech", 2010), film('Unrelated Comedy', 2021),
  ]);
  const shelves = covered('curatedShelves(["movie"], 3).map(s => ({ name: s.list.name, owned: s.records.length, sub: curatedShelfSub(s), cards: curatedShelfCards(s).length }))');
  const awardShelf = shelves.find(s => s.name === 'Recent Award Winners');
  assert.ok(awardShelf, 'the most-covered shelf is offered');
  assert.equal(awardShelf.owned, 5);
  assert.equal(awardShelf.cards, 5);
  // The subtitle states the gap, which is the discovery signal: what is left.
  assert.match(awardShelf.sub, /^5 of 25 owned · 20 still to find$/);
  // A rail keeps the shelf's own ranking, not the catalog's alphabetical order.
  assert.deepEqual(
    covered('curatedShelves(["movie"], 1)[0].records.slice(0, 5).map(r => r.item.title)'),
    ['The Departed', 'No Country for Old Men', 'Slumdog Millionaire', 'The Hurt Locker', "The King's Speech"],
  );
});

test('a curated television rail shows series cards, not episode posters', () => {
  const get = shelfHarness(
    ['The Sopranos', 'The Wire', 'Breaking Bad', 'Succession', 'The Leftovers']
      .flatMap(name => [episode(`a-${name}`, name, 1, 1), episode(`b-${name}`, name, 1, 2)]),
  );
  const cards = get('curatedShelfCards(curatedShelves(["tvShow"], 1)[0])');
  assert.equal(cards.length, 5);
  assert.match(cards[0], /data-action="open-show"/);
  assert.doesNotMatch(cards[0], /data-action="open-detail"/);
});

test('a saved shelf offers to reopen itself instead of adding a duplicate', () => {
  const get = shelfHarness([film('The Departed', 2006)], 'lists = [{ id: "l1", name: "Recent Award Winners" }];');
  // Nothing in this library is covered, so reach for the shelf object directly.
  const control = get('curatedShelfControl({ list: { id: "curated-0", name: "Recent Award Winners" } })');
  assert.match(control, /Followed · open/);
  assert.match(control, /data-action="use-recommended-list"/);
  get('lists = []');
  assert.match(
    get('curatedShelfControl({ list: { id: "curated-0", name: "Recent Award Winners" } })'),
    /Follow list/,
  );
});

test('the browser layout never overrides the palette, so every theme is selectable', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  // The layout is a structure choice. When it re-declared the palette tokens it
  // outranked every theme block and the picker silently did nothing.
  const block = css.slice(css.indexOf('/* ── Rails browser'), css.indexOf('/* ── Persistent now-playing'));
  assert.doesNotMatch(block, /--(bg|panel|panel2|line|text|muted|accent|gold|accent-dark)\s*:/,
    'the Rails layout declares no palette tokens');
  // Earthy is the :root default; every other palette declares its own tokens at
  // body level, where it outranks the defaults.
  assert.match(css, /:root \{[^}]*--bg:/);
  for (const theme of ['techmore', 'bunny']) {
    assert.match(css, new RegExp(`body\\[data-theme="${theme}"\\][^{]*\\{[^}]*--bg:`), theme);
  }
  assert.match(libraryHTML, /<option value="bunny">Space Bunny<\/option>/);
});

test('no palette token is aliased on :root, where var() would freeze it to Earthy', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  // A custom property declared on :root that references another custom property
  // resolves against :root's value, not the body-level theme value. `--chip-bg:
  // var(--panel2)` therefore stayed pinned to the Earthy dark #1f2618 and every
  // theme put its own text colour on a dark chip. Palettes own their tokens.
  const aliases = [...css.matchAll(/^\s*:root\s*\{([^}]*)\}/gm)]
    .flatMap(([, block]) => [...block.matchAll(/(--[\w-]+)\s*:\s*var\(/g)].map(m => m[1]));
  assert.deepEqual(aliases, [], `aliased on :root: ${aliases.join(', ')}`);
});

test('the phone layout docks the tab bar and stops the page scrolling sideways', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
  assert.ok(phone.length > 0, 'a phone breakpoint exists');
  // Docked, so a thumb reaches the catalog switcher without scrolling past
  // the header. It stays the same <nav>, so tab state logic is untouched.
  assert.match(phone, /nav\.tabs\s*\{[^}]*position:\s*fixed/);
  assert.match(phone, /nav\.tabs\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(phone, /nav\.tabs\s*\{[^}]*env\(safe-area-inset-bottom/);
  // The tab bar was the widest thing on the page (567px inside a 393px
  // viewport) and was not a scroll container, so the whole page panned.
  assert.match(phone, /\.header-tools\s*\{[^}]*overflow-x:\s*auto/);
  assert.match(phone, /\.filter-modes\s*\{[^}]*flex-wrap:\s*nowrap[^}]*overflow-x:\s*auto/);
  // The facet chip wall was 484px of an 852px screen.
  assert.match(phone, /#metadataChips\s*\{[^}]*flex-wrap:\s*nowrap/);
  // Touch targets were 21-29px tall.
  assert.match(phone, /min-height:\s*44px/);
  // backdrop-filter on the header would make it the containing block for the
  // fixed tab bar and trap it inside the sticky header.
  assert.match(phone, /header\s*\{[^}]*backdrop-filter:\s*none/);
});

test('the phone movie detail is an opaque bottom sheet, not a side rail', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
  // Tapping a card used to update a panel below the entire page, so it looked
  // like the tap did nothing.
  assert.match(phone, /body \.catalog-layout \.catalog-detail\s*\{[^}]*position:\s*fixed/);
  assert.match(phone, /body \.catalog-layout \.catalog-detail\s*\{[^}]*max-height:\s*84vh/);
  // Opaque, so shelf art does not bleed through the synopsis. The selector
  // needs the body prefix to outrank a palette's translucent panel gradient.
  assert.match(phone, /body \.catalog-layout \.catalog-detail\s*\{[^}]*background:\s*var\(--panel\)[^}]*background-image:\s*none/);
  // Collapsed means "no sheet", not the 54px desktop sliver.
  assert.match(phone, /\.catalog-layout\.detail-collapsed \.catalog-detail\s*\{\s*display:\s*none/);
});

test('the header control cluster is a display:contents wrapper on desktop', () => {
  // The phone layout needs a hook to make the search and the filter selects one
  // swipeable row. `display: contents` gives it one without changing the
  // desktop header, which must stay a single flex row.
  assert.match(libraryHTML, /<div class="header-tools">[\s\S]*id="watched"[\s\S]*id="sort"[\s\S]*id="settingsBtn"[\s\S]*<\/div>/);
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  assert.match(css, /\.header-tools\s*\{\s*display:\s*contents/);
});

test('Space Bunny is a registered palette, not just a stylesheet', () => {
  // The Go page renderer rewrites data-theme before the first paint and falls
  // back to earthy for an unknown preset, so an unregistered name would be
  // served as Earthy and then re-painted as Space Bunny.
  const webui = fs.readFileSync(`${__dirname}/../webui.go`, 'utf8');
  assert.match(webui, /preset != "dark" && preset != "techmore" && preset != "bunny"/);
  const handlers = fs.readFileSync(`${__dirname}/../handlers.go`, 'utf8');
  assert.match(handlers, /case "bunny":[\s\S]{0,320}?Accent:\s+"#6FE3C3"/);
});

// --- multi-part books -----------------------------------------------------
//
// A book delivered as many files is one book. The real library has a 147-file
// recording whose head part is 142 seconds and whose whole runtime is 7.8
// hours: before this, the card read "2:22" and pressing play streamed that one
// file and stopped.

const part = (id, bookGroupID, bookPartIndex, durationSeconds, extra = {}) => ({
  id, title: 'Complications: A Surgeon\'s Notes', kind: 'audiobook', year: 2003,
  format: 'm4b', bookGroupID, bookPartIndex, bookPartCount: 3,
  durationSeconds, ...extra,
});

test('a multi-part book is one card, represented by its head part', () => {
  const get = catalog([
    part('p1', 'bk', 1, 142), part('p2', 'bk', 2, 900), part('p3', 'bk', 3, 800),
    { id: 'single', title: 'Dune', kind: 'audiobook', year: 1965, format: 'm4b', durationSeconds: 3600 },
  ]);
  const shown = get('visibleItems().map(i => i.id)');
  assert.deepEqual(shown.sort(), ['p1', 'single']);
  // The head part is what represents the book, never a trailing file.
  assert.equal(get('visibleItems().some(i => i.id === "p2")'), false);
});

test('a book collapses to one card even with dedup switched off', () => {
  // The collapse is about the book's identity, not about duplicate suppression.
  // Leaving it inside the dedup branch meant "show every copy" turned a
  // 147-part book back into 147 cards.
  const get = catalog([
    part('p1', 'bk', 1, 142), part('p2', 'bk', 2, 900), part('p3', 'bk', 3, 800),
  ]);
  assert.equal(get('(dedupEnabled = false, visibleItems().length)'), 1);
});

test('a book card reports the whole runtime, not one file', () => {
  const get = catalog([part('p1', 'bk', 1, 142), part('p2', 'bk', 2, 900), part('p3', 'bk', 3, 800)]);
  // The harness stubs formatTime to String(), so this asserts the *total* the
  // card is given -- 1842s rather than the head part's 142s.
  assert.equal(get('runtimeLabel(items[0])'), '1842');
  assert.match(get('cardHTML(items[0])'), /3 files/);
});

test('two different books that share a title stay two cards', () => {
  // The grouping is by bookGroupID, never by title: two recordings of the same
  // book are different books.
  const get = catalog([
    part('a1', 'bkA', 1, 600), part('a2', 'bkA', 2, 600),
    part('b1', 'bkB', 1, 700), part('b2', 'bkB', 2, 700),
  ]);
  assert.equal(get('visibleItems().length'), 2);
});

test('parts are ordered by their index, not by arrival', () => {
  const get = catalog([part('p3', 'bk', 3, 800), part('p1', 'bk', 1, 142), part('p2', 'bk', 2, 900)]);
  // Only the head part is a key: a trailing file is reachable *through* the
  // head, which is why the head is what represents the book.
  assert.equal(get('partsOf(items[0])'), null);
  assert.deepEqual(get('partsOf(items.find(i => i.id === "p1")).map(p => p.id)'), ['p1', 'p2', 'p3']);
});

test('a book is not finished until every part is', () => {
  // One part's seconds against the whole book's runtime reported a completed
  // recording as barely started.
  const get = catalog(
    [part('p1', 'bk', 1, 1000), part('p2', 'bk', 2, 1000), part('p3', 'bk', 3, 1000)],
    [{ id: 'p1', seconds: 990, duration: 1000 }, { id: 'p2', seconds: 990, duration: 1000 }],
  );
  const agg = get('progressForItem(items[0])');
  assert.equal(agg.seconds, 1980);
  assert.equal(agg.duration, 3000);
  assert.equal(get('isWatched(progressForItem(items[0]), items[0])'), false);
  assert.equal(get('inProgress(progressForItem(items[0]), items[0])'), true);
});

test('a single-file book is untouched by any of this', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', year: 1965, format: 'm4b', durationSeconds: 3600 }],
                       [{ id: 'dune', seconds: 1800, duration: 3600 }]);
  assert.equal(get('partsOf(items[0])'), null);
  assert.equal(get('progressForItem(items[0]).seconds'), 1800);
  assert.equal(get('runtimeLabel(items[0])'), '3600');
  assert.equal(get('visibleItems().length'), 1);
});

test('resume opens the part that was started, not the first one', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)],
    [{ id: 'p1', seconds: 100, duration: 100 }, { id: 'p2', seconds: 40, duration: 100 }],
  );
  assert.equal(get('resumePartIndex(partsOf(items[0]))'), 1);
});

test('resume skips parts that are already finished', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)],
    [{ id: 'p1', seconds: 100, duration: 100 }, { id: 'p2', seconds: 50, duration: 100 }],
  );
  assert.equal(get('resumePartIndex(partsOf(items.find(i => i.id === "p1")))'), 1);
});

test('resume follows the most recently played part after a manual jump', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)],
    [{ id: 'p1', seconds: 40, duration: 100, updatedAt: '2026-09-25T10:00:00Z' },
     { id: 'p3', seconds: 20, duration: 100, updatedAt: '2026-09-26T10:00:00Z' }],
  );
  assert.equal(get('resumePartIndex(partsOf(items[0]))'), 2);
});

test('resume advances after the most recently played part finished', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)],
    [{ id: 'p1', seconds: 40, duration: 100, updatedAt: '2026-09-25T10:00:00Z' },
     { id: 'p2', seconds: 100, duration: 100, updatedAt: '2026-09-26T10:00:00Z' }],
  );
  assert.equal(get('resumePartIndex(partsOf(items[0]))'), 2);
});

test('a book nobody started opens at part one', () => {
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100)]);
  assert.equal(get('resumePartIndex(partsOf(items[0]))'), 0);
});

test('the player walks the parts and stops after the last one', () => {
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)]);
  // advanceBookPart walks forward and reports when the book is over, which is
  // what stops the "ended" handler from looping past the last file.
  assert.equal(get('(startBookPlaybackTest = (nowPlayingParts = partsOf(items[0]), nowPlayingPartIndex = 0, advanceBookPart()))'), true);
  assert.equal(get('nowPlayingPartIndex'), 1);
  assert.equal(get('advanceBookPart()'), true);
  assert.equal(get('nowPlayingPartIndex'), 2);
  assert.equal(get('advanceBookPart()'), false);
});

test('progress is written to the part being played, not the book head', () => {
  // The server keys progress by item id, and the head row's id is a real file
  // the listener is not currently hearing. Writing the head's id would resume
  // the book at the wrong file.
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100)]);
  assert.equal(get('(nowPlayingParts = partsOf(items[0]), nowPlayingPartIndex = 1, currentProgressTargetID())'), 'p2');
  assert.equal(get('(nowPlayingParts = null, currentProgressTargetID())'), null);
});

test('a checkpoint tells the server which saved version it is updating', async () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 600 }],
    [{ id: 'dune', itemID: 'dune', seconds: 120, duration: 600, updatedAt: '2026-11-16T17:00:00Z' }]);
  let request = null;
  get.context.fetch = (url, options) => {
    request = { url, body: JSON.parse(options.body) };
    return Promise.resolve({ ok: true, status: 200,
      json: async () => ({ itemID: 'dune', seconds: 135, duration: 600, updatedAt: '2026-11-16T17:01:00Z' }) });
  };
  await get.async(`writeProgressCheckpoint({ itemID: 'dune', seconds: 135, duration: 600,
    updatedAt: '2026-11-16T17:01:00Z', baseUpdatedAt: '2026-11-16T17:00:00Z' })`);
  assert.equal(request.url, '/api/progress/dune');
  assert.equal(request.body.baseUpdatedAt, '2026-11-16T17:00:00Z');
  assert.equal(request.body.seconds, 135);
});

test('a rejected checkpoint adopts the newer server position', async () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 60770 }],
    [{ id: 'dune', itemID: 'dune', seconds: 3494.9, duration: 60770, updatedAt: '2026-11-16T18:44:00Z' }]);
  get('adoptServerProgress({ itemID: "dune", seconds: 3494.9, duration: 60770, updatedAt: "2026-11-16T18:44:00Z" }, ' +
      '{ itemID: "dune", seconds: 3860, duration: 60770, updatedAt: "2026-11-16T17:50:00Z" })');
  const record = get('progressByID.get("dune")');
  assert.equal(record.seconds, 3860);
  assert.equal(record.updatedAt, '2026-11-16T17:50:00Z');
});

test('following a rejected checkpoint seeks to the newer server position', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 60770 }],
    [{ id: 'dune', itemID: 'dune', seconds: 3494.9, duration: 60770, updatedAt: '2026-11-16T18:44:00Z' }]);
  get.context.fetch = () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  const position = get(`(nowPlayingItem = items[0], nowPlayingMode = 'audio', nowPlayingParts = null,
    $("#npMedia").duration = 60770, $("#npMedia").currentTime = 3494.9,
    adoptServerProgress(
      { itemID: 'dune', seconds: 3494.9, duration: 60770, updatedAt: '2026-11-16T18:44:00Z' },
      { itemID: 'dune', seconds: 3860, duration: 60770, updatedAt: '2026-11-16T17:50:00Z' }),
    $("#npMedia").currentTime)`);
  assert.equal(position, 3860);
});

test('resume correction moves forward to a newer position without rewinding', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 600 }]);
  get.context.fetch = () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  const [forward, backward] = get(`(() => {
    const media = $("#npMedia");
    media.duration = 600; media.paused = false;
    media.currentTime = 100;
    seekToSavedPosition(media, { seconds: 300 });
    const forward = media.currentTime;
    media.currentTime = 400;
    seekToSavedPosition(media, { seconds: 200 });
    return [forward, media.currentTime];
  })()`);
  assert.equal(forward, 300);
  assert.equal(backward, 400);
});

test('an authoritative refresh replaces a stale tab position but keeps unsaved work', async () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 60770 },
                       { id: 'emma', title: 'Emma', kind: 'audiobook', format: 'm4b', durationSeconds: 1000 }],
    [{ id: 'dune', itemID: 'dune', seconds: 3494.9, duration: 60770, updatedAt: '2026-11-16T18:44:00Z' },
     { id: 'emma', itemID: 'emma', seconds: 500, duration: 1000, updatedAt: '2026-11-16T18:40:00Z' }]);
  // Emma has a checkpoint that has not reached the server yet.
  get(`(savePendingProgress({ itemID: 'emma', seconds: 500, duration: 1000, updatedAt: '2026-11-16T18:40:00Z' }), pendingProgress().length)`);
  get.context.fetch = url => Promise.resolve({ ok: true, status: 200, json: async () => (
    String(url).startsWith('/api/progress/')
      ? { itemID: 'emma', seconds: 500, duration: 1000, updatedAt: '2026-11-16T18:40:01Z' }
      : { progress: [
          { itemID: 'dune', seconds: 3860, duration: 60770, updatedAt: '2026-11-16T17:50:00Z' },
          { itemID: 'emma', seconds: 90, duration: 1000, updatedAt: '2026-11-16T18:30:00Z' },
        ] }
  ) });
  await get.async('refreshProgressFromServer(true)');
  assert.equal(get('progressByID.get("dune").seconds'), 3860);
  assert.equal(get('progressByID.get("emma").seconds'), 500);
});

test('a progress refresh asks for saved positions, not the whole library', async () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 600 }]);
  const requested = [];
  get.context.fetch = url => {
    requested.push(String(url));
    return Promise.resolve({ ok: true, status: 200, json: async () => ({
      progress: [{ itemID: 'dune', seconds: 240, duration: 600, updatedAt: '2026-11-16T17:50:00Z' }] }) });
  };
  assert.equal(await get.async('refreshProgressFromServer(true)'), true);
  assert.deepEqual(requested, ['/api/progress']);
  assert.equal(get('progressByID.get("dune").seconds'), 240);
});

test('a settled checkpoint clears its pending entry even when the clock was clamped', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', format: 'm4b', durationSeconds: 600 }]);
  get(`(savePendingProgress({ itemID: 'dune', seconds: 300, duration: 600, updatedAt: '2099-01-01T00:00:00Z' }), pendingProgress().length)`);
  assert.equal(get('pendingProgress().length'), 1);
  get(`settleProgressCheckpoint({ itemID: 'dune', seconds: 300, duration: 600, updatedAt: '2099-01-01T00:00:00Z' },
      { itemID: 'dune', seconds: 300, duration: 600, updatedAt: '2026-11-16T18:00:00Z' })`);
  assert.equal(get('pendingProgress().length'), 0);
  assert.equal(get('progressByID.get("dune").updatedAt'), '2026-11-16T18:00:00Z');
});

test('the now-playing panel says which part of the book is playing', () => {
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 100), part('p3', 'bk', 3, 100)]);
  assert.equal(get('(nowPlayingParts = partsOf(items[0]), nowPlayingPartIndex = 2, bookPartLabel())'), 'Part 3 of 3');
});

test('a single-file book is not part-labelled', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', year: 1965, format: 'm4b', durationSeconds: 3600 }]);
  assert.equal(get('bookPartLabel()'), '');
});

// --- the phone player ------------------------------------------------------

test('the tab bar is icon-only on a phone but keeps its accessible names', () => {
  // Hiding the labels must not take the accessible name with them, so the text
  // lives in a .tab-label span and each button carries an aria-label.
  for (const tab of ['all', 'movies', 'tvshows', 'documentaries', 'audiobooks', 'books']) {
    const re = new RegExp(`<button data-tab="${tab}"[^>]*aria-label="[^"]+"[^>]*>` +
                          `<span class="tab-ico" aria-hidden="true">`);
    assert.match(libraryHTML, re, `tab ${tab} needs an aria-label and an icon span`);
  }
  assert.match(libraryHTML, /<span class="tab-label">Audiobooks<\/span>/);

  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
  assert.match(phone, /nav\.tabs \.tab-label \{ display: none; \}/);
  // Equal shares let the optional All tab join without the bar scrolling sideways.
  assert.match(phone, /nav\.tabs button \{\s*flex: 1 1 0;/);
});

test('the phone grid is denser than the desktop one', () => {
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
  const m = phone.match(/main\.grid \{ grid-template-columns: repeat\(auto-fill, minmax\((\d+)px/);
  assert.ok(m, 'the phone grid overrides its column width');
  assert.ok(Number(m[1]) < 132, `phone cards got bigger (${m[1]}px), not denser`);
});

test('the player shows time left in the whole book, not the current file', () => {
  // A 7-hour book on a 5-minute file would otherwise always read "4:55 left",
  // which reads as though the book were nearly over.
  const get = catalog([part('p1', 'bk', 1, 300), part('p2', 'bk', 2, 300), part('p3', 'bk', 3, 300)]);
  assert.equal(get('(nowPlayingParts = partsOf(items[0]), nowPlayingPartIndex = 0, bookTimeline().total)'), 900);
  assert.equal(get('bookTimeline().offset'), 0);
  assert.equal(get('bookTimeline().multi'), true);
  // Part 2 starts 300s into the book, not at zero.
  assert.equal(get('(nowPlayingPartIndex = 1, bookTimeline().offset)'), 300);
  // ...and part 3 at 600.
  assert.equal(get('(nowPlayingPartIndex = 2, bookTimeline().offset)'), 600);
});

test('switching parts immediately shows the new book position before metadata loads', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 300), part('p2', 'bk', 2, 300), part('p3', 'bk', 3, 300)],
    [{ id: 'p2', seconds: 50, duration: 300 }],
  );
  assert.deepEqual(
    get('(nowPlayingItem=items[0], nowPlayingParts=partsOf(items[0]), nowPlayingPartIndex=1, nowPlayingMode="audio", loadBookPart(false), [$("#npCur").textContent, $("#npDur").textContent, $("#npEta").textContent, $("#npSeek").value])'),
    ['350', '900', '550 left', '389'],
  );
});

test('the centered timeline switches book/chapter scope and cycles three time modes', () => {
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 200)]);
  const result = get(`(() => {
    nowPlayingItem=items[0]; nowPlayingMode="audio";
    nowPlayingParts=partsOf(items[0]); nowPlayingPartIndex=1;
    $("#npMedia").currentTime=30; $("#npMedia").duration=200;
    $("#npMedia").playbackRate=2;
    nowPlayingChaptersAvailable=true;
    nowPlayingChapters=[
      {index:1,title:"Opening",partID:"p1",partIndex:1,startSeconds:0,endSeconds:100},
      {index:2,title:"The Crossing",partID:"p2",partIndex:2,startSeconds:100,endSeconds:160},
      {index:3,title:"Arrival",partID:"p2",partIndex:2,startSeconds:160,endSeconds:300},
    ];
    npProgressScope="book"; npTimeDisplay="total";
    renderPlaybackProgress(bookTimeline());
    const bookLabel=$("#npScopeLabel").textContent;
    const bookTime={mode:$("#npTimeModeLabel").textContent,value:$("#npTimeValue").textContent};
    const progressControlsVisible=!$("#npBookProgressControls").hidden;
    const legacyReadoutsHidden=$("#npLegacySeekReadouts").hidden;
    const timeStyle=$("#npTimeToggle").dataset.displayStyle;
    togglePlaybackScope();
    const section=playbackProgressTimeline(bookTimeline());
    const chapterLabel=$("#npScopeLabel").textContent;
    const chapterElapsed=$("#npProgressElapsed").textContent;
    const chapterTotal={mode:$("#npTimeModeLabel").textContent,value:$("#npTimeValue").textContent};
    togglePlaybackTimeDisplay();
    const chapterRemaining={mode:$("#npTimeModeLabel").textContent,value:$("#npTimeValue").textContent};
    togglePlaybackTimeDisplay();
    const chapterETA={mode:$("#npTimeModeLabel").textContent,value:$("#npTimeValue").textContent};
    const finishAt=playbackFinishAt(section,10000);
    togglePlaybackTimeDisplay();
    const cycledBack=$("#npTimeModeLabel").textContent;
    return {bookLabel,bookTime,progressControlsVisible,legacyReadoutsHidden,timeStyle,chapterLabel,chapterElapsed,chapterTotal,chapterRemaining,chapterETA,finishAt,cycledBack,
      scope:section.scope,start:section.start,position:section.position,total:section.total,
      chapterContext:$("#npPartLabel").textContent};
  })()`);
  assert.deepEqual(result, {
    bookLabel: 'Book · 3 chapters',
    bookTime: {mode:'Total',value:'300'},
    progressControlsVisible: true, legacyReadoutsHidden: true, timeStyle: 'plain',
    chapterLabel: 'Chapter 2 of 3',
    chapterElapsed: '30',
    chapterTotal: {mode:'Total',value:'60'},
    chapterRemaining: {mode:'Left',value:'30'},
    chapterETA: {mode:'ETA',value:result.chapterETA.value},
    finishAt: 25000,
    cycledBack: 'Total',
    scope: 'chapter', start: 100, position: 30, total: 60,
    chapterContext: 'Chapter 2 of 3 · Part 2 of 2 · 2003',
  });
  assert.notEqual(result.chapterETA.value, '—');
});

test('switching parts preserves the selected playback speed after media load', () => {
  const get = catalog([part('p1', 'bk', 1, 300), part('p2', 'bk', 2, 300)]);
  assert.equal(
    get('($("#npRate").value="1.25", nowPlayingItem=items[0], nowPlayingParts=partsOf(items[0]), nowPlayingPartIndex=1, loadBookPart(false), $("#npMedia").playbackRate)'),
    1.25,
  );
});

test('a single-file item reports its own duration and position', () => {
  const get = catalog([{ id: 'dune', title: 'Dune', kind: 'audiobook', year: 1965, format: 'm4b', durationSeconds: 3600 }]);
  assert.equal(get('(nowPlayingParts = null, bookTimeline().total)'), 0);
  assert.equal(get('bookTimeline().multi'), false);
});

test('the seek bar addresses the whole book', () => {
  // iOS reports seekto in whole-book coordinates. The on-page slider can scope
  // to one chapter, but it maps back to book coordinates before seeking.
  const get = catalog([part('p1', 'bk', 1, 600), part('p2', 'bk', 2, 600), part('p3', 'bk', 3, 600)]);
  const src = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  // The slider maps through its selected book/chapter range, not media.duration.
  assert.match(src, /const target = view\.start \+ \(Number\(event\.target\.value\) \/ 1000\) \* view\.total;/);
  assert.doesNotMatch(src, /Number\(event\.target\.value\) \/ 1000\) \* media\.duration/);
  // And the lock screen routes through the same function rather than assigning
  // media.currentTime, which would be per-file.
  const seekto = src.slice(src.indexOf('handler("seekto"'), src.indexOf('handler("stop"'));
  assert.match(seekto, /seekBookTo\(details\.seekTime\)/);
  assert.doesNotMatch(seekto, /media\.currentTime = details\.seekTime/);
  assert.equal(get('(nowPlayingParts = partsOf(items[0]), nowPlayingPartIndex = 2, bookTimeline().offset)'), 1200);
});

test('the lock screen gets the author, the narrator and the series', () => {
  // An audiobook's useful credits are author/narrator/series; "album" was only
  // ever a TV show's title, so the island showed a blank line.
  const src = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  assert.match(src, /narr\. \$\{item\.narrator\}/);
  assert.match(src, /album: item\.showTitle \|\| item\.series/);
});

test('the audiobook player has readable timeline contrast and listening controls', () => {
  assert.match(libraryHTML, /id="npEta"/);
  assert.match(libraryHTML, /id="npScopeToggle"/);
  assert.match(libraryHTML, /id="npTimeToggle"/);
  assert.match(libraryHTML, /id="npProgressElapsed"/);
  assert.match(libraryHTML, /id="npTimeModeLabel"/);
  assert.match(libraryHTML, /id="npTimeValue"/);
  assert.match(libraryHTML, /id="npBookProgressControls"/);
  assert.match(libraryHTML, /id="playerTimeStyleSel"[\s\S]*?option value="pill"/);
  assert.match(libraryHTML, /id="chapterNumeralsSel"[\s\S]*?option value="roman"/);
  assert.match(libraryHTML, /class="np-time-toggle np-time-plain"/);
  assert.doesNotMatch(libraryHTML, /class="np-scope-chevron"/);
  assert.match(libraryHTML, /class="np-progress-caption">ELAPSED<\/span>/);
  assert.match(libraryHTML, /aria-label="Elapsed time in the selected progress scope"/);
  assert.match(libraryHTML, /id="npMobileToggle"/);
  assert.match(libraryHTML, /id="npMobileKind"/);
  assert.match(libraryHTML, /id="npDetails"/);
  assert.match(libraryHTML, /id="npQueue"/);
  assert.match(libraryHTML, /id="npQueueList"/);
  assert.match(libraryHTML, /id="npSleepOverlay"/);
  const css = fs.readFileSync(`${__dirname}/library.css`, 'utf8');
  assert.match(css, /\.np-progress-position\s*\{[^}]*display:inline-flex/);
  assert.match(css, /\.np-scope-toggle\s*\{[^}]*border:0;[^}]*background:transparent/);
  assert.match(css, /\.np-time-toggle\.np-time-plain\s*\{[^}]*border:0;[^}]*background:transparent/);
  const techmoreAudioPlayer = css.match(/body\[data-theme="techmore"\] \.nowplaying\.np-audio-mode\s*\{[^}]*\}/)?.[0] || '';
  assert.match(techmoreAudioPlayer, /--text:#f7f5ee/);
  assert.match(techmoreAudioPlayer, /--muted:#c1cab9/);
  assert.match(techmoreAudioPlayer, /--accent:#e6c57d/);
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'));
  assert.match(phone, /body\.np-expanded \.nowplaying\.np-audio-mode \{[^}]*background:/);
  assert.match(phone, /body\.np-expanded \.np-title \{[^}]*color:var\(--np-fg\)/);
  assert.match(phone, /body\.np-expanded \.np-controls \.np-play \{[^}]*width:84px/);
  assert.match(phone, /body:not\(\.np-expanded\) \.np-bar \{/);
  assert.match(phone, /body:not\(\.np-expanded\) \.np-controls #npBack/);
  assert.match(phone, /body:not\(\.np-expanded\) \.np-queue \{ display:none; \}/);
  // The list is rendered only for a multi-part audiobook and is controlled by
  // the same expanded player state as the rest of the listening surface.
  const src = fs.readFileSync(`${__dirname}/library.js`, 'utf8');
  assert.match(src, /function setPlayerExpanded\(expanded\)/);
  assert.match(src, /function isMobileViewport\(\)/);
  assert.match(src, /function closeDetailOnMobile\(\)/);
  assert.match(src, /setPlayerExpanded\(mode === "audio" && isMobileViewport\(\)\)/);
  assert.match(src, /function renderPartQueue\(\)/);
  assert.match(src, /on\("#npMobileToggle"/);
  assert.match(src, /on\("#npQueueList"/);
  assert.match(src, /if \(\!\(tl\.total > 0\) \|\| \(!tl\.multi && nowPlayingMode !== "audio"\)\)/);
});

test('audiobook chapter scope supports compact Arabic and Roman numeral labels', () => {
  const get = catalog([part('p1', 'bk', 1, 100), part('p2', 'bk', 2, 200)]);
  const result = get(`(() => {
    nowPlayingItem=items[0]; nowPlayingMode="audio";
    nowPlayingParts=partsOf(items[0]); nowPlayingPartIndex=1;
    $("#npMedia").currentTime=30; $("#npMedia").duration=200;
    nowPlayingChaptersAvailable=true;
    nowPlayingChapters=[
      {index:1,title:"Opening",partID:"p1",partIndex:1,startSeconds:0,endSeconds:100},
      {index:2,title:"The Crossing",partID:"p2",partIndex:2,startSeconds:100,endSeconds:160},
      {index:3,title:"Arrival",partID:"p2",partIndex:2,startSeconds:160,endSeconds:300},
    ];
    npProgressScope="section"; renderPlaybackProgress(bookTimeline());
    const arabic=$("#npScopeLabel").textContent;
    setPlayerTimeReadoutStyle("pill");
    const pillStyle=$("#npTimeToggle").dataset.displayStyle;
    setPlayerTimeReadoutStyle("plain");
    const plainStyle=$("#npTimeToggle").dataset.displayStyle;
    setPlayerChapterNumerals("roman");
    const roman=$("#npScopeLabel").textContent;
    const romanContext=$("#npPartLabel").textContent;
    togglePlaybackScope();
    const romanBook=$("#npScopeLabel").textContent;
    return {arabic,pillStyle,plainStyle,roman,romanContext,romanBook,examples:[1,4,9,14,40,944,3999,4000].map(formatChapterNumber)};
  })()`);
  assert.deepEqual(result, {
    arabic: 'Chapter 2 of 3', pillStyle: 'pill', plainStyle: 'plain',
    roman: 'Chapter II of III', romanContext: 'Chapter II of III · Part 2 of 2 · 2003', romanBook: 'Book · III chapters',
    examples: ['I','IV','IX','XIV','XL','CMXLIV','MMMCMXCIX','4000'],
  });
  assert.equal(get.preference('sonder.player.timeReadoutStyle'), 'plain');
  assert.equal(get.preference('sonder.player.chapterNumerals'), 'roman');
});

test('AirPlay output appears only when available and opens the native picker', () => {
  assert.match(libraryHTML, /id="npAirPlay"[^>]*aria-label="Choose AirPlay output"[^>]*hidden disabled/);
  assert.match(libraryHTML, /class="np-airplay-icon"/);
  assert.match(librarySource, /webkitplaybacktargetavailabilitychanged/);
  assert.match(librarySource, /webkitShowPlaybackTargetPicker\(\)/);
  assert.match(librarySource, /webkitcurrentplaybacktargetiswirelesschanged/);
  const get = catalog([{ id:'book', title:'Book', kind:'audiobook', format:'m4b' }]);
  assert.deepEqual(get(`(() => {
    const media = $("#npMedia"), button = $("#npAirPlay");
    media.pickerCalls = 0;
    media.webkitShowPlaybackTargetPicker = () => { media.pickerCalls++; };
    syncAirPlayAvailabilityListener();
    media.listeners.webkitplaybacktargetavailabilitychanged({ availability: "available" });
    const visible = !button.hidden && !button.disabled;
    button.listeners.click();
    media.webkitCurrentPlaybackTargetIsWireless = true;
    media.listeners.webkitcurrentplaybacktargetiswirelesschanged();
    const connected = [button.getAttribute("aria-pressed"), button.getAttribute("aria-label"), button.title];
    media.listeners.webkitplaybacktargetavailabilitychanged({ availability: "not-available" });
    const hidden = button.hidden && button.disabled;
    stopAirPlayAvailabilityListener();
    return [visible, media.pickerCalls, connected, hidden,
      media.listeners.webkitplaybacktargetavailabilitychanged === undefined,
      media.listeners.webkitcurrentplaybacktargetiswirelesschanged === undefined];
  })()`), [true, 1, ['true', 'AirPlay output connected', 'AirPlay output connected'], true, true, true]);
});

test('sleep timer choices replace one another and can be turned off', () => {
  const get = catalog([{ id:'book', title:'Book', kind:'audiobook', format:'m4b' }]);
  assert.equal(get('(setSleepTimer("part"), npSleepAtPartEnd)'), true);
  assert.equal(get('(setSleepTimer("15"), npSleepAtPartEnd)'), false);
  assert.equal(get('npSleepDeadline > Date.now()'), true);
  assert.equal(get('(setSleepTimer("off"), npSleepDeadline)'), 0);
});

test('an elapsed sleep timer pauses playback and tells the listener', () => {
  const get = catalog([{ id:'book', title:'Book', kind:'audiobook', format:'m4b' }]);
  assert.deepEqual(
    get('(nowPlayingItem=items[0], $("#npMedia").paused=false, setSleepTimer("15"), npSleepDeadline=Date.now()-1, checkSleepTimer(), [$("#npMedia").paused, npSleepDeadline, $("#npStatus").textContent])'),
    [true, 0, 'Sleep timer ended. Playback paused.'],
  );
});

test('"End of chapter" pauses where the playing chapter ends', () => {
  const get = catalog([{ id:'book', title:'Book', kind:'audiobook', format:'m4b' }]);
  const setup = 'nowPlayingItem=items[0], nowPlayingChaptersAvailable=true, nowPlayingChapters=[{index:1,startSeconds:0,endSeconds:60},{index:2,startSeconds:60,endSeconds:120}], $("#npMedia").paused=false, $("#npMedia").currentTime=30';
  assert.deepEqual(get(`(${setup}, renderSleepTimer(), setSleepTimer("chapter"), [npSleepChapterEnd, $("#npSleepLabel").textContent, $("#npSleepChapter").hidden])`),
    [60, 'End of chapter', false]);
  // Playing across the chapter end pauses there.
  assert.deepEqual(get('($("#npMedia").currentTime=59.9, checkSleepTimer(), [$("#npMedia").paused, npSleepChapterEnd, $("#npStatus").textContent])'),
    [true, null, 'Sleep timer ended. Playback paused.']);
  // A seek well past the end follows the chapter now playing instead.
  assert.deepEqual(get(`(${setup}, setSleepTimer("chapter"), $("#npMedia").currentTime=100, checkSleepTimer(), [$("#npMedia").paused, npSleepChapterEnd])`),
    [false, 120]);
  // Another timer choice replaces it, and a book without chapters hides the option.
  assert.equal(get('(setSleepTimer("15"), npSleepChapterEnd)'), null);
  assert.equal(get('(nowPlayingChapters=[], renderSleepTimer(), $("#npSleepChapter").hidden)'), true);
});

test('the library player remembers the playback speed it shares with the rails page', () => {
  const get = catalog([{ id:'book', title:'Book', kind:'audiobook', format:'m4b' }]);
  get('($("#npRate").value = "1.5", $("#npRate").listeners.change(), 0)');
  assert.equal(get.preference('sonder.player.rate'), '1.5');
  assert.match(libraryHTML, /data-np-sleep="chapter" id="npSleepChapter" hidden/);
  assert.match(librarySource, /readPlayerPreference\("sonder\.player\.rate", "1", NP_RATES\)/);
});

test('a book is filtered by the watched filter using its whole progress', () => {
  const get = catalog(
    [part('p1', 'bk', 1, 1000), part('p2', 'bk', 2, 1000)],
    [{ id: 'p1', seconds: 1000, duration: 1000 }, { id: 'p2', seconds: 1000, duration: 1000 }],
  );
  assert.equal(get('($("#watched").value = "watched", visibleItems().length)'), 1);
  assert.equal(get('($("#watched").value = "unwatched", visibleItems().length)'), 0);
});

test('listening shelves prioritize saved progress and exclude finished bookmarks', () => {
  const books = [part('p1','book',1,100), part('p2','book',2,100),
    {id:'new',title:'New',kind:'audiobook',durationSeconds:100},
    {id:'done',title:'Done',kind:'audiobook',durationSeconds:100},
    {id:'old',title:'Old',kind:'audiobook',durationSeconds:100}];
  const get = catalog(books, [
    {id:'p2',seconds:30,duration:100,updatedAt:'2026-10-03T12:00:00Z'},
    {id:'old',seconds:30,duration:100,updatedAt:'2026-10-02T12:00:00Z'},
    {id:'done',seconds:100,duration:100}]);
  get('readingState.queue = ["new", "done", "p1"]; 0');
  assert.deepEqual(get('listeningShelves(visibleItems()).continuing.map(i=>i.id)'), ['p1','old']);
  assert.deepEqual(get('listeningShelves(visibleItems()).bookmarked.map(i=>i.id)'), ['new']);
  assert.match(get('listeningCardHTML(items[0])'), /aria-label="Resume/);
});

test('downloads enumerate every source part in playback order', () => {
  const get = catalog([part('p2','book',2,100),part('p1','book',1,100)]);
  const markup = get('audiobookDownloadsMarkup(items[0])');
  assert.ok(markup.indexOf('/p1/download') < markup.indexOf('/p2/download'));
  assert.match(markup, /does not make the browser player available offline/);
  const detail = librarySource.slice(librarySource.indexOf('function renderBookDetail('), librarySource.indexOf('function openBookPage('));
  assert.ok(detail.indexOf('id="bookDetailResume"') < detail.indexOf('${bookProgressMarkup(item)}'));
});

test('alternate audiobook players checkpoint continuously and on suspend', () => {
  for (const name of ['audiobooks.html','audiobooks-beta.html']) {
    const source = fs.readFileSync(`${__dirname}/${name}`, 'utf8');
    const code = source.slice(source.indexOf('    function updatePlayback('), source.indexOf('\n    }', source.indexOf('    function updatePlayback(')) + 6);
    let clock = 10000;
    const writes = [];
    const player = {duration:100,currentTime:20};
    const context = vm.createContext({metadataReady:true,lastSavedAt:0,
      Date:{now:()=>clock},document:{querySelector:()=>null,querySelectorAll:()=>[]},
      formatTime:String,currentChapter:()=>null,saveProgress:(...args)=>{writes.push(args);return Promise.resolve();}});
    vm.runInContext(code,context);
    context.player = player;
    vm.runInContext('updatePlayback("part", [], player)',context);
    clock = 10500;
    vm.runInContext('updatePlayback("part", [], player)',context);
    assert.equal(writes.length,1,name);
    clock = 20000;
    vm.runInContext('updatePlayback("part", [], player)',context);
    assert.equal(writes.length,2,name);
    assert.match(source,/window.addEventListener\("pagehide", flushProgress\)/);
    assert.match(source,/player.addEventListener\("pause", flushProgress\)/);
    assert.match(source,/player.src !== source \|\| expectedPart !== partIndex/);
    assert.match(source,/keepalive:\s*true/);
  }
});


test('audiobook cover frames contain artwork independently of intrinsic size', () => {
  assert.match(libraryCSS, /\.audiobook-mode \.card img\.poster \{ position:absolute; inset:0; width:100%; height:100%; object-fit:contain;/);
  assert.match(libraryCSS, /book-detail-cover \{ position:relative; width:220px; height:330px;/);
});

test('recording tools detect all MP3 parts and avoid duplicate book tags', () => {
  const get = catalog([part('p1','book',1,100), {...part('p2','book',2,100),format:'mp3'}], [], true);
  assert.equal(get('bookIsMP3(items[0])'), true);
  assert.deepEqual(get('distinctBookTags({author:"Author", genres:["Fiction", "Audiobook"], tags:["fiction", "Author", "open-library", "Space"]})'), ['Fiction','Space']);
  assert.equal(get('bookEditionASIN({metadataIDSource:"audible",metadataID:"b08g9prs1k"})'), 'B08G9PRS1K');
  assert.equal(get('safeBookSourceURL("javascript:alert(1)")'), '');
});

test('chapter preview requires compatible runtime and edition review', () => {
  const get = catalog([{id:'book',title:'Book',kind:'audiobook',format:'mp3',durationSeconds:100}], [], true);
  get('bookChapterPreviews.set("book", {title:"Other edition", matchConfidence:"runtime-mismatch", runtimeSeconds:200, localDurationSeconds:100, chapters:[]}); 0');
  assert.match(get('chapterPreviewMarkup(items[0])'), /Runtime does not match/);
  assert.match(get('chapterPreviewMarkup(items[0])'), /data-action="apply-book-chapters"[^>]+disabled/);
  get('bookChapterPreviews.set("book", {title:"Book", matchConfidence:"runtime-compatible-needs-edition-review", runtimeSeconds:100, localDurationSeconds:100, chapters:[]}); 0');
  assert.match(get('chapterPreviewMarkup(items[0])'), /I checked the title, narrator and edition/);
  assert.doesNotMatch(get('chapterPreviewMarkup(items[0])'), /data-action="apply-book-chapters"[^>]+disabled/);
});

test('detail chapter jump starts the correct part at explicit local time', () => {
  const get = catalog([part('p1','book',1,100),part('p2','book',2,100)], [], true);
  get('playBookDetailChapter("p1", 102); 0');
  assert.equal(get('nowPlayingPartIndex'), 1);
  get('npMedia().duration = 100; npMedia().listeners.loadedmetadata(); 0');
  assert.equal(get('npMedia().currentTime'), 2);
});


test('catalog insights uses measured units and honest empty states', () => {
  const evaluate = catalog([], [], false, true);
  assert.equal(evaluate('insightsBytes(1024 ** 3)'), '1.00 GiB');
  assert.equal(evaluate('insightsLatency(0, 0)'), '—');
  assert.equal(evaluate('insightsLatency(0.025, 1)'), '25.0 µs');
  const markup = evaluate('insightsMarkup({})');
  assert.match(markup, /No recorded listening or reading sessions/);
  assert.match(markup, /No read timing samples yet/);
  assert.match(markup, /not SQL query or disk-write timings/);
  assert.match(markup, /Activity before session recording is unavailable/);
  assert.doesNotMatch(markup, /NaN|undefined/);
});

test('catalog insights preserves genre totals and clickable multipart rankings', () => {
  const evaluate = catalog([], [], false, true);
  const markup = evaluate(`insightsMarkup({totalGenreCount:25, genres:[{name:"Fantasy",titles:12}], totals:{titles:20,files:55,bytes:1024}, largestTitles:[{id:"first-part", title:"Book",kind:"audiobook",files:9,bytes:100}], largestFiles:[{id:"part-2",name:"02.mp3",title:"Book",bytes:50}],catalogAccess:{operations:[{operation:"get",count:4,averageMs:2,maxMs:3,lastMs:1}]}})`);
  assert.match(markup, /<strong>25<\/strong><span>Recorded genres/);
  assert.match(markup, /15 most common of 25 genres/);
  assert.match(markup, /data-action="open-detail" data-id="first-part"/);
  assert.match(markup, /9 files/);
  assert.match(markup, /02.mp3/);
  assert.match(markup, /2.00 ms/);
  assert.match(markup, /<th scope="col">Average/);
});

test('catalog folder scope filters mixed libraries and recalculates sizes', () => {
  const evaluate = catalog([], [], false, true);
  const result = evaluate(`insightsFolderScope({name:"root",itemCount:3,sizeBytes:60,files:[{kind:"movie",sizeBytes:10}],children:[{name:"mixed",files:[{kind:"audiobook",sizeBytes:20},{kind:"movie",sizeBytes:30}],children:[]}]},"audiobook")`);
  assert.equal(result.itemCount, 1);
  assert.equal(result.sizeBytes, 20);
  assert.equal(result.files.length, 0);
  assert.equal(result.children[0].files.length, 1);
  assert.match(libraryHTML, /id="catalogInsightsBtn"[^>]*data-settings-tab="storage"/);
  assert.match(librarySource, /generation !== insightsRequestGeneration/);
});

test('the desktop player bar offers the sleep timer', () => {
  // Before the base stylesheet hid #npSleep, so only the expanded phone
  // player could set a sleep timer.
  assert.doesNotMatch(libraryCSS, /^\.np-tools #npSleep, \.np-tools #npDetails \{ display:none; \}/m);
  assert.match(libraryCSS, /^\.np-tools #npSleep \{ display:inline-flex;/m);
  assert.match(libraryCSS, /^\.np-sleep-overlay \{ position:absolute;/m);
});

test('repeat searches reuse each item\'s searchable text and notice edited fields', () => {
  const c = catalog([
    movie('a', 1999, { title: 'Café Society', summary: 'A quiet letter' }),
    movie('b', 2001, { title: 'The Second Winter', summary: 'Snow' }),
  ]);
  const search = q => { c.context.fields.q = q; return c('visibleItems().map(i => i.id)'); };
  assert.deepEqual(search('cafe quiet'), ['a']);
  c('var foldCalls = 0; { const fold = foldDiacritics; foldDiacritics = s => { foldCalls++; return fold(s); }; } 0');
  assert.deepEqual(search('2nd'), ['b']);
  // Only the query itself is normalized; before, every field of every item was.
  assert.equal(c('foldCalls'), 1);
  c('items[1].title = "Harbor"; 0');
  assert.deepEqual(search('harbor'), ['b']);
  assert.deepEqual(search('2nd'), []);
});
