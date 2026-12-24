// ==UserScript==
// @name         Steam Workshop to Skymods (Victoria 3)
// @namespace    local.skymods
// @version      6.4
// @description  Build modpacks per game from any Steam Workshop, check for updates since your last download, and download them via Skymods with automatic ModsBase handling.
// @match        https://steamcommunity.com/sharedfiles/filedetails/*
// @match        https://steamcommunity.com/workshop/filedetails/*
// @match        https://steamcommunity.com/workshop/browse/*
// @match        https://steamcommunity.com/app/*/workshop*
// @match        https://skymods.io/*
// @match        https://beta.skymods.io/*
// @match        https://modsbase.com/*
// @match        https://www.modsbase.com/*
// @grant        GM_setClipboard
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        window.close
// @connect      skymods.io
// @connect      beta.skymods.io
// @connect      api.steampowered.com
// ==/UserScript==

// The ModsBase auto-download steps are merged from
// https://greasyfork.org/en/scripts/581183-modsbase-auto-download (MIT, Star_tanuki07)

(function () {
  'use strict';

  const SKYMODS = 'https://skymods.io/';
  const SKY_BASE = 'https://skymods.io';
  const DATA = 'modpacks';
  const GAME_NAMES = 'gameNames';
  const GAP = 4000; // pause between tabs, to go easy on the site
  const CLOSE_DELAY = 8000; // after the final Download File click
  const DOWNLOAD_SELECTOR = 'a.dl2-btn[href], .dl2-zone a[href], .dl-btn-wrap a[href]';

  if (location.hostname === 'steamcommunity.com') onSteam();
  else if (/^(www\.)?(beta\.)?skymods\.io$/i.test(location.hostname)) onSkymodsJob();
  else onFileHost();

  function waitForElement(selector, callback, interval = 500, timeout = 30000) {
    const startTime = Date.now();
    const timer = setInterval(() => {
      const el = document.querySelector(selector);
      if (el) {
        clearInterval(timer);
        callback(el);
      } else if (Date.now() - startTime > timeout) {
        clearInterval(timer);
      }
    }, interval);
  }

  function decodeEntities(s) {
    return String(s)
      .replace(/&amp;/g, '&')
      .replace(/&#38;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  // Returns null when the page is not a real Skymods search results page yet.
  function extractSkymods(source, id) {
    const raw = typeof source === 'string' ? source : (source && source.documentElement ? source.documentElement.outerHTML : '');
    if (!raw) return null;

    // skymods.io embeds the result list in a Next.js payload where quotes are escaped.
    const clean = raw.replace(/\\"/g, '"');
    const ready = /Search results|Workshop ID lookup|"steamId":|data-umami-event="download"|aria-label="Download"/i.test(clean);
    if (!ready) return null;

    const idStr = String(id);
    const re = /"steamId":\s*(\d+)([\s\S]{0,5000})/g;
    let m;
    while ((m = re.exec(clean))) {
      if (m[1] !== idStr) continue;
      const tail = m[2];
      const url = (tail.match(/"downloadUrl":\s*"([^"]+)"/) || [])[1];
      if (!url) continue;
      const date = (tail.match(/"workshopUpdatedAt":\s*"([^"]+)"/) || [])[1];
      const ts = date ? Date.parse(date.replace(/^\$D?/, '')) : NaN;
      return { url: decodeEntities(url), revision: Number.isFinite(ts) ? ts : null };
    }

    // Fallback for pages where the ModsBase link contains the Steam id in the file name.
    const byName = clean.match(new RegExp('"downloadUrl":\\s*"([^"]+/' + idStr + '_[^"]+\\.html)"'));
    if (byName) return { url: decodeEntities(byName[1]), revision: null };

    return { missing: true };
  }

  function skymodsResult(ex, updated) {
    if (ex.missing) return { state: 'missing', updated };
    let state = 'unknown';
    if (ex.revision && updated) {
      // one day of slack for time zones
      state = updated * 1000 - ex.revision > 86400000 ? 'old' : 'ok';
    }
    return { state, url: ex.url, revision: ex.revision ? new Date(ex.revision) : null, updated };
  }

  // Scrapes a Skymods search inside a real tab, where Cloudflare can be passed
  function onSkymodsJob() {
    const m = location.hash.match(/^#smjob=([^&]+)&id=(\d+)/);
    if (!m) return;
    const jobId = decodeURIComponent(m[1]);
    const id = m[2];
    const resKey = 'skyres_' + jobId;
    const ackKey = 'skyack_' + jobId;
    let done = false;

    const finish = ex => {
      if (done) return;
      done = true;
      GM_setValue(resKey, ex || { blocked: true });
      // Wait until the Steam tab confirms it received the result before closing
      const started = Date.now();
      const closeWhenAcked = () => {
        if (GM_getValue(ackKey) || Date.now() - started > 20000) {
          GM_deleteValue(resKey);
          GM_deleteValue(ackKey);
          window.close();
          return;
        }
        setTimeout(closeWhenAcked, 150);
      };
      setTimeout(closeWhenAcked, 150);
    };

    const tryParse = () => {
      let ex = null;
      try { ex = extractSkymods(document, id); } catch (e) { ex = null; }
      if (!ex) return false; // still on the challenge page or results not loaded yet
      finish(ex);
      return true;
    };

    if (tryParse()) return;
    const started = Date.now();
    const timer = setInterval(() => {
      if (tryParse()) clearInterval(timer);
      else if (Date.now() - started > 100000) {
        clearInterval(timer);
        finish(null);
      }
    }, 1000);
  }

  // ---------- Steam: modpacks ----------

  function onSteam() {
    // --- which game is this page for? ---
    function detectGame() {
      const params = new URLSearchParams(location.search);
      let appId = params.get('appid') || '';
      const pathMatch = location.pathname.match(/^\/app\/(\d+)/);
      if (!appId && pathMatch) appId = pathMatch[1];
      if (!appId) {
        for (const a of document.querySelectorAll('a[data-appid], a[href*="steamcommunity.com/app/"], a[href*="store.steampowered.com/app/"]')) {
          const fromData = (a.dataset.appid || '').trim();
          const fromHref = ((a.getAttribute('href') || '').match(/\/app\/(\d+)/) || [])[1];
          if (/^\d+$/.test(fromData)) { appId = fromData; break; }
          if (fromHref) { appId = fromHref; break; }
        }
      }

      let name = (document.querySelector('.apphub_AppName')?.textContent || '').trim();
      if (!name) {
        const tm = document.title.match(/^The Steam Workshop for (.+)$/);
        if (tm) name = tm[1].trim();
      }

      const names = GM_getValue(GAME_NAMES, {});
      if (appId && name && names[appId] !== name) {
        names[appId] = name;
        GM_setValue(GAME_NAMES, names);
      }
      if (!name && appId && names[appId]) name = names[appId];

      const key = appId ? 'app_' + appId : (name ? 'name_' + name : 'unknown');
      return { key, name: name || (appId ? 'App ' + appId : 'Unknown game') };
    }

    const game = detectGame();

    // --- storage: one set of modpacks per game ---
    function loadAll() {
      const saved = GM_getValue(DATA);
      if (saved && saved.games) return saved;

      // migrate the old single-list format (and the even older "collection" list) into this game
      let legacy = null;
      if (saved && saved.packs) {
        legacy = saved;
      } else {
        const old = GM_getValue('collection', []);
        legacy = { active: 'My modpack', packs: { 'My modpack': old.map(id => ({ id, name: '' })) } };
      }
      const migrated = {
        games: {
          [game.key]: {
            name: game.name,
            active: legacy.active || 'My modpack',
            packs: legacy.packs || { 'My modpack': [] }
          }
        }
      };
      GM_setValue(DATA, migrated);
      return migrated;
    }

    function gameData(data) {
      let g = data.games[game.key];
      if (!g) {
        g = data.games[game.key] = { name: game.name, active: 'My modpack', packs: { 'My modpack': [] } };
      }
      if (g.name !== game.name) g.name = game.name;
      return g;
    }

    function change(fn) {
      const data = loadAll();
      fn(gameData(data));
      GM_setValue(DATA, data);
      refresh();
      if (manager) {
        drawManager();
        fetchNames();
      }
    }
    const activeMods = data => {
      const g = gameData(data);
      return g.packs[g.active];
    };
    const has = (data, id) => activeMods(data).some(m => m.id === id);
    const addMods = ids => change(d => {
      for (const id of ids) if (!d.packs[d.active].some(m => m.id === id)) d.packs[d.active].push({ id, name: '' });
    });
    const toggle = id => change(d => {
      if (d.packs[d.active].some(m => m.id === id)) d.packs[d.active] = d.packs[d.active].filter(m => m.id !== id);
      else d.packs[d.active].push({ id, name: '' });
    });

    // --- small UI helpers ---
    const make = (tag, css, text) => {
      const el = document.createElement(tag);
      el.style.cssText = css || '';
      if (text) el.textContent = text;
      return el;
    };
    const makeButton = (color, text, onClick) => {
      const b = make('button',
        'padding:8px 12px;border:0;border-radius:4px;color:#fff;cursor:pointer;font-size:13px;background:' + color, text);
      b.type = 'button';
      b.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      return b;
    };
    const GREEN = '#5c7e10', BLUE = '#1a73a8', RED = '#8b2e2e', GREY = '#4a5561', AMBER = '#b07d1a';
    // Change the text only when needed, so the observer below does not loop
    const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };

    // --- floating panel ---
    const params = new URLSearchParams(location.search);
    const pageId = location.pathname.includes('filedetails') ? params.get('id') : null;
    const collectionIds = () => [...document.querySelectorAll('.collectionChildren .collectionItem[id^="sharedfile_"]')]
      .map(el => el.id.replace('sharedfile_', ''));
    const isCollection = !!pageId && collectionIds().length > 0;
    let manager = null;
    let queue = null; // set while tabs are opening/downloading

    const panel = make('div',
      'position:fixed;right:20px;bottom:20px;z-index:99999;display:flex;flex-direction:column;gap:6px');
    document.body.appendChild(panel);

    let single = null;
    let pageDirect = null;
    let browseAdd = null;
    let browseDirect = null;

    const visibleIds = () => [...new Set(
      [...document.querySelectorAll('a[href*="filedetails/?id="]')]
        .map(a => new URL(a.href).searchParams.get('id'))
        .filter(Boolean)
    )];
    // Steam rebuilt the workshop listings with hashed class names, so cards are found by structure
    // instead: the smallest box holding a thumbnail, exactly one mod id and a text link to it.
    function idsIn(el) {
      return new Set([...el.querySelectorAll('a[href*="filedetails/?id="]')]
        .map(a => new URL(a.href).searchParams.get('id')).filter(Boolean));
    }

    function cardRootFor(link) {
      const named = link.closest('.workshopItem, .collectionItem, [id^="sharedfile_"]');
      if (named) return named;
      const id = new URL(link.href).searchParams.get('id');
      for (let el = link.parentElement, depth = 0; el && el !== document.body && depth < 6; el = el.parentElement, depth++) {
        const inner = idsIn(el);
        if (inner.size !== 1 || !inner.has(id) || !el.querySelector('img')) continue;
        if ([...el.querySelectorAll('a[href*="filedetails/?id="]')].some(a => a.textContent.trim())) return el;
      }
      return null;
    }

    function cardsOnPage() {
      const seen = new Set();
      const out = [];
      for (const link of document.querySelectorAll('a[href*="filedetails/?id="]')) {
        if (panel.contains(link) || (manager && manager.contains(link))) continue;
        const id = new URL(link.href).searchParams.get('id');
        if (!id || seen.has(id)) continue;
        const card = cardRootFor(link);
        if (!card) continue;
        seen.add(id);
        out.push({ card, id });
      }
      return out;
    }

    const isBrowsePage = !isCollection && !pageId &&
      (/^\/(workshop\/(browse|results|files)|app\/\d+\/workshop)/i.test(location.pathname) || cardsOnPage().length > 1);

    if (isCollection) {
      panel.append(makeButton(BLUE, 'Add whole collection to modpack', () => addMods(collectionIds())));
      pageDirect = makeButton(GREEN, '', () => directDownload(collectionIds().map(id => ({ id, name: '' }))));
      panel.append(pageDirect);
    } else if (pageId) {
      single = makeButton(BLUE, '', () => toggle(pageId));
      panel.append(makeButton(GREEN, 'Download this mod', () => downloadPack([{ id: pageId, name: '' }])),
        makeButton(GREEN, 'Direct download', () => directDownload([{ id: pageId, name: '' }])), single);
    } else if (isBrowsePage) {
      browseAdd = makeButton(BLUE, '', () => addMods(visibleIds()));
      browseDirect = makeButton(GREEN, '', () => directDownload(visibleIds().map(id => ({ id, name: '' }))));
      panel.append(browseAdd, browseDirect);
    }
    const all = makeButton(GREEN, '', () => downloadPack(activeMods(loadAll())));
    const checkBtn = makeButton(BLUE, 'Check for updates', () => checkUpdates());
    panel.append(all, checkBtn, makeButton(GREY, 'Manage modpacks', openManager));

    // --- small squares: one pair per card on listings, one pair in a mod page's subscribe box ---
    const isListing = isCollection || isBrowsePage;
    let verBtn = null;
    let versionJob = false;
    if (isListing) {
      verBtn = makeButton(BLUE, 'Check versions on this page', checkVersions);
      panel.append(verBtn);
    }

    const makeSquare = (color, onClick) => {
      const b = make('button',
        'width:22px;height:22px;padding:0;border:0;border-radius:4px;color:#fff;font-size:12px;' +
        'line-height:22px;text-align:center;cursor:pointer;background:' + color, '');
      b.type = 'button';
      b.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      return b;
    };

    const steamTs = () => GM_getValue('steamTs', {});

    // none = never downloaded, current = downloaded the newest known version, stale = downloaded an older one
    function downloadState(id) {
      const dl = GM_getValue('dl_' + id);
      if (!dl) return 'none';
      const current = steamTs()[id] || (updates[id] && updates[id].current) || 0;
      return current && dl.updated && current > dl.updated ? 'stale' : 'current';
    }

    function squareBox(id, css) {
      const box = make('div', css || 'display:flex;gap:4px;margin-top:4px');
      box.className = 'sm-squares';
      const add = makeSquare(BLUE, () => toggle(id));
      add.dataset.smAdd = id;
      const dl = makeSquare(GREEN, () => directDownload([{ id, name: '' }]));
      dl.dataset.smDl = id;
      box.append(add, dl);
      return box;
    }

    function syncSquares(box, id, pack) {
      const [add, dl] = box.children;
      const inPack = pack.some(m => m.id === id);
      const addState = inPack ? 'in' : 'out';
      if (add.dataset.smState !== addState) {
        add.dataset.smState = addState;
        setText(add, inPack ? '✓' : '+');
        add.title = inPack ? 'In modpack (click to remove)' : 'Add to modpack';
      }
      const state = downloadState(id);
      if (dl.dataset.smState !== state) {
        dl.dataset.smState = state;
        dl.style.background = state === 'stale' ? AMBER : GREEN;
        setText(dl, state === 'none' ? '↓' : state === 'stale' ? '↻' : '✓');
        dl.title = state === 'none' ? 'Not downloaded yet'
          : state === 'stale' ? 'Downloaded an older version, a newer one is on Steam'
            : 'Downloaded the newest known version';
      }
    }

    function paintCards() {
      if (!isListing) return;
      const pack = activeMods(loadAll());
      for (const { card, id } of cardsOnPage()) {
        let box = card.querySelector(':scope > .sm-squares');
        if (!box) {
          box = squareBox(id);
          card.append(box);
        }
        syncSquares(box, id, pack);
      }
    }

    // --- on a mod page, the same pair inside Steam's own "Subscribe to download" box ---
    let headBox = null;
    function subscribeHost() {
      const el = document.querySelector('.game_area_purchase_game, .subscribeButton, .subContainer');
      if (el) return el;
      const btn = document.getElementById('SubscribeItemBtn');
      if (btn) return btn.parentElement;
      const label = [...document.querySelectorAll('h1 span')].find(s => /subscribe to download/i.test(s.textContent));
      return label ? label.closest('div') : null;
    }

    function paintSubscribeBox() {
      if (!pageId || isCollection) return;
      if (!headBox || !headBox.isConnected) {
        const host = subscribeHost();
        if (!host) return;
        headBox = squareBox(pageId, 'display:flex;gap:6px;align-items:center;margin-top:10px');
        host.append(headBox);
      }
      syncSquares(headBox, pageId, activeMods(loadAll()));
    }

    async function checkVersions() {
      if (versionJob) return;
      const ids = isListing ? cardsOnPage().map(c => c.id) : visibleIds();
      if (!ids.length) return;
      versionJob = true;
      refresh();
      await steamUpdatedMany(ids); // caches the times into steamTs
      versionJob = false;
      refresh();
      if (manager) drawManager();
    }

    function refresh() {
      const data = loadAll();
      const g = gameData(data);
      if (single) setText(single, has(data, pageId) ? '✓ In modpack (remove)' : '+ Add to modpack');
      if (pageDirect) setText(pageDirect, `Direct download collection (${collectionIds().length})`);
      if (browseAdd) setText(browseAdd, `Add visible mods (${visibleIds().length})`);
      if (browseDirect) setText(browseDirect, `Direct download visible (${visibleIds().length})`);
      if (!queue) setText(all, `Download "${g.active}" (${g.packs[g.active].length})`);
      setText(checkBtn, updateJob ? 'Checking updates… (click to stop)' : 'Check for updates');
      if (verBtn) setText(verBtn, versionJob ? 'Checking versions…' : `Check versions (${visibleIds().length})`);
      paintCards();
      paintSubscribeBox();
    }

    // --- downloading ---
    const statuses = {}; // id -> result of the last Skymods check
    const updates = {}; // id -> result of the last "Check for updates"
    let updateJob = null;

    function request(method, url, data) {
      return new Promise((resolve, reject) => GM_xmlhttpRequest({
        method, url, data, timeout: 20000,
        headers: data ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {},
        onload: r => {
          if (r.status >= 200 && r.status < 300) return resolve(r.responseText);
          const err = new Error('HTTP ' + r.status);
          err.status = r.status;
          reject(err);
        },
        onerror: () => reject(new Error('network error')),
        ontimeout: () => reject(new Error('timeout'))
      }));
    }

    // Remember the Steam update times so the card squares can tell "downloaded the newest" from "downloaded an older one"
    function rememberTimes(map) {
      const cached = GM_getValue('steamTs', {});
      let touched = false;
      for (const [k, v] of Object.entries(map)) {
        if (v && cached[k] !== v) { cached[k] = v; touched = true; }
      }
      if (touched) GM_setValue('steamTs', cached);
    }

    // Unix time of the last update on Steam, or 0 if unknown
    async function steamUpdated(id) {
      try {
        const text = await request('POST',
          'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/',
          'itemcount=1&publishedfileids%5B0%5D=' + id);
        const t = JSON.parse(text).response.publishedfiledetails[0].time_updated || 0;
        if (t) rememberTimes({ [id]: t });
        return t;
      } catch (e) {
        return 0;
      }
    }

    // Same lookup for many mods at once (100 per request)
    async function steamUpdatedMany(ids) {
      const map = {};
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const body = 'itemcount=' + chunk.length +
          chunk.map((id, j) => '&publishedfileids%5B' + j + '%5D=' + encodeURIComponent(id)).join('');
        try {
          const text = await request('POST',
            'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', body);
          const list = JSON.parse(text).response.publishedfiledetails || [];
          for (const item of list) {
            if (item && item.publishedfileid) map[item.publishedfileid] = item.time_updated || 0;
          }
          rememberTimes(map);
        } catch (e) { /* leave these unknown */ }
        if (i + 100 < ids.length) await new Promise(r => setTimeout(r, 500));
      }
      return map;
    }

    // Used when GM_xmlhttpRequest is blocked by Cloudflare: the real tab scrapes the page instead
    let skyTabFailed = false;
    let firstSkyTab = true;

    function closeTabHandle(handle) {
      try {
        if (handle && typeof handle.close === 'function') handle.close();
        else if (typeof handle === 'function') handle();
      } catch (e) { /* ignore */ }
    }

    async function checkViaTab(id, updated) {
      if (skyTabFailed) return { state: 'error', updated, blocked: true };
      const jobId = id + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      const url = SKY_BASE + '/search?q=' + encodeURIComponent(id) + '#smjob=' + encodeURIComponent(jobId) + '&id=' + id;
      let closedByUser = false;
      const handle = GM_openInTab(url, { active: firstSkyTab, insert: true });
      firstSkyTab = false;
      if (handle && typeof handle === 'object') {
        try { handle.onclose = () => { closedByUser = true; }; } catch (e) { /* ignore */ }
      }

      const read = () => {
        const ex = GM_getValue('skyres_' + jobId);
        if (!ex) return null;
        GM_deleteValue('skyres_' + jobId);
        GM_setValue('skyack_' + jobId, 1); // the Skymods tab closes itself after seeing this
        setTimeout(() => GM_deleteValue('skyack_' + jobId), 10000);
        setTimeout(() => closeTabHandle(handle), 2500); // fallback if the tab cannot close itself
        return ex.blocked ? { state: 'error', updated, blocked: true } : skymodsResult(ex, updated);
      };

      const deadline = Date.now() + 60000;
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 400));
        let res = read();
        if (res) return res;
        if (closedByUser) {
          // give the value a moment to show up if the tab closed itself right after saving
          for (let i = 0; i < 6 && !res; i++) {
            await new Promise(r => setTimeout(r, 150));
            res = read();
          }
          if (res) return res;
          break;
        }
      }
      GM_deleteValue('skyres_' + jobId);
      GM_setValue('skyack_' + jobId, 1);
      setTimeout(() => GM_deleteValue('skyack_' + jobId), 5000);
      closeTabHandle(handle);
      skyTabFailed = true;
      return { state: 'error', updated, blocked: true };
    }

    async function check(id) {
      const updated = await steamUpdated(id);
      let ex = null;
      try {
        const html = await request('GET', SKY_BASE + '/search?q=' + encodeURIComponent(id));
        ex = extractSkymods(html, id);
      } catch (e) {
        ex = null;
      }
      if (!ex) return await checkViaTab(id, updated);
      return skymodsResult(ex, updated);
    }

    const day = d => new Date(d).toISOString().slice(0, 10);
    function describe(r) {
      if (!r) return '';
      if (r.state === 'ok') return 'Up to date';
      if (r.state === 'old') return `OLDER on Skymods (${day(r.revision)}, Steam ${day(r.updated * 1000)})`;
      if (r.state === 'missing') return 'NOT on Skymods';
      if (r.state === 'unknown') return 'Available, version not checked';
      if (r.blocked) return 'Could not check (Skymods blocked by Cloudflare)';
      return 'Could not check';
    }

    // --- check for updates since the last download ---
    // dl_<id> = { at: local ms of the final Download File click, updated: Steam time_updated at that moment }
    function updateState(mod, currentUpdated) {
      const dl = GM_getValue('dl_' + mod.id);
      if (!dl) {
        return { state: GM_getValue('file_' + mod.id) ? 'untracked' : 'new' };
      }
      if (!currentUpdated) return { state: 'unknown', dl };
      if (dl.updated) {
        return { state: currentUpdated > dl.updated ? 'updated' : 'current', dl, current: currentUpdated };
      }
      if (dl.at && currentUpdated * 1000 > dl.at + 60000) {
        return { state: 'updated', dl, current: currentUpdated };
      }
      return { state: 'current', dl, current: currentUpdated };
    }

    function describeUpdate(r) {
      if (!r) return '';
      if (r.state === 'updated') return `UPDATE available (Steam ${day(r.current * 1000)}, last download ${day(r.dl.at)})`;
      if (r.state === 'new') return 'Not downloaded yet';
      if (r.state === 'untracked') return 'Downloaded before version tracking';
      if (r.state === 'unknown') return 'Steam version could not be checked';
      return 'Up to date with last download';
    }

    async function checkUpdates() {
      if (queue) return;
      if (updateJob) { // second click stops
        updateJob.stopped = true;
        return;
      }
      const mods = activeMods(loadAll()).slice();
      if (!mods.length) {
        alert('This modpack is empty. Add some mods first.');
        return;
      }
      const job = updateJob = { stopped: false };
      refresh();

      const ids = [...new Set(mods.map(m => m.id))];
      const current = await steamUpdatedMany(ids);
      if (job.stopped) {
        updateJob = null;
        refresh();
        return;
      }

      const results = mods.map(mod => {
        const cur = current[mod.id] || 0;
        return { mod, ...updateState(mod, cur), current: cur };
      });
      updateJob = null;
      for (const r of results) updates[r.mod.id] = r;
      refresh();
      if (manager) drawManager();
      showUpdateReport(results);
    }

    function showUpdateReport(results) {
      if (report) { report.remove(); report = null; }
      const g = gameData(loadAll());
      report = make('div',
        'position:fixed;top:10%;left:50%;transform:translateX(-50%);width:520px;max-width:92vw;max-height:75vh;' +
        'overflow:auto;z-index:100001;padding:16px;background:#1b2838;color:#dfe3e6;border:1px solid #66c0f4;' +
        'border-radius:6px;box-shadow:0 8px 30px #000;font-size:14px');

      const byState = state => results.filter(r => r.state === state);
      const updated = byState('updated');
      const fresh = byState('new');
      const untracked = byState('untracked');
      const unknown = byState('unknown');
      const current = byState('current');

      report.append(make('h3', 'margin:0 0 10px;color:#fff',
        `Updates for "${g.active}" (${game.name})`));
      report.append(make('div', 'margin-bottom:6px',
        `${results.length} mods checked: ${updated.length} updated, ${fresh.length} not downloaded, ` +
        `${untracked.length} untracked, ${current.length} up to date` +
        (unknown.length ? `, ${unknown.length} could not check` : '') + '.'));

      for (const [state, title] of [
        ['updated', 'Updated since last download'],
        ['new', 'Not downloaded yet'],
        ['untracked', 'Downloaded before version tracking'],
        ['unknown', 'Could not check']
      ]) {
        const group = byState(state);
        if (!group.length) continue;
        report.append(make('div', 'margin-top:8px;font-weight:bold', `${title} (${group.length})`));
        for (const r of group) {
          const a = make('a', 'display:block;color:#66c0f4', `${r.mod.name || 'Mod ' + r.mod.id}: ${describeUpdate(r)}`);
          a.href = 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + r.mod.id;
          a.target = '_blank';
          report.append(a);
        }
      }

      const close = () => { report.remove(); report = null; };
      const start = list => () => {
        if (queue) return;
        close();
        downloadPack(list);
      };
      const buttons = make('div', 'display:flex;gap:6px;margin-top:14px;flex-wrap:wrap');
      if (updated.length) {
        buttons.append(makeButton(GREEN, `Download updates (${updated.length})`, start(updated.map(r => r.mod))));
      }
      const pendingFresh = [...fresh, ...untracked];
      if (pendingFresh.length) {
        buttons.append(makeButton(GREEN, `Download new / untracked (${pendingFresh.length})`,
          start(pendingFresh.map(r => r.mod))));
      }
      buttons.append(makeButton(GREY, 'Close', close));
      report.append(buttons);
      document.body.appendChild(report);
    }

    function openMod({ id, url, updated }, active = false) {
      GM_openInTab(url.split('#')[0] + '#sm=' + id + '&u=' + (updated || 0), { active, insert: true });
    }

    async function openAll(results) {
      const job = queue = { stopped: false };
      for (let i = 0; i < results.length && !job.stopped; i++) {
        setText(all, `Opening ${i + 1} / ${results.length} (click to stop)`);
        delete updates[results[i].id];
        openMod(results[i]);
        await new Promise(r => setTimeout(r, GAP));
      }
      queue = null;
      refresh();
    }

    // Resolves the mod(s) on Skymods and opens ModsBase right away, without the report
    async function directDownload(mods) {
      if (queue) return;
      if (!mods.length) return;
      skyTabFailed = false;
      firstSkyTab = true;
      const job = queue = { stopped: false };
      const failed = [];
      for (let i = 0; i < mods.length && !job.stopped; i++) {
        const { id, name } = mods[i];
        setText(all, `Direct download ${i + 1} / ${mods.length} (click to stop)`);
        const result = { id, name, ...await check(id) };
        statuses[id] = result;
        if (manager) drawManager();
        if (result.url) {
          delete updates[id];
          openMod(result, mods.length === 1);
          if (i + 1 < mods.length && !job.stopped) await new Promise(r => setTimeout(r, GAP));
        } else {
          failed.push(result);
        }
      }
      queue = null;
      refresh();
      if (failed.length && !job.stopped) showReport(failed);
    }

    async function downloadPack(mods) {
      if (queue) { // second click stops
        queue.stopped = true;
        return;
      }
      if (!mods.length) return;
      skyTabFailed = false;
      firstSkyTab = true;
      const job = queue = { stopped: false };
      const results = [];
      for (let i = 0; i < mods.length && !job.stopped; i++) {
        setText(all, `Checking ${i + 1} / ${mods.length} (click to stop)`);
        const { id, name } = mods[i];
        const result = { id, name, ...await check(id) };
        statuses[id] = result;
        results.push(result);
        if (manager) drawManager();
        await new Promise(r => setTimeout(r, 1000));
      }
      queue = null;
      refresh();
      if (!job.stopped) showReport(results);
    }

    let report = null;
    function showReport(results) {
      if (report) report.remove();
      report = make('div',
        'position:fixed;top:10%;left:50%;transform:translateX(-50%);width:520px;max-width:92vw;max-height:75vh;' +
        'overflow:auto;z-index:100001;padding:16px;background:#1b2838;color:#dfe3e6;border:1px solid #66c0f4;' +
        'border-radius:6px;box-shadow:0 8px 30px #000;font-size:14px');
      const available = results.filter(r => r.url);
      const current = results.filter(r => r.state === 'ok');
      const blocked = results.some(r => r.state === 'error' && r.blocked);

      report.append(make('h3', 'margin:0 0 10px;color:#fff',
        `${available.length} of ${results.length} mods available`));
      if (blocked) {
        report.append(make('div', 'margin:0 0 8px;padding:8px;background:#3a2a2a;border-radius:4px',
          'Skymods is asking for a Cloudflare check. Complete it in the Skymods tab if one opened, ' +
          'or open Skymods, then try again.'));
      }
      for (const [state, title] of [['missing', 'Not on Skymods'], ['old', 'Older version on Skymods'],
        ['unknown', 'Version not checked'], ['error', 'Could not check']]) {
        const group = results.filter(r => r.state === state);
        if (!group.length) continue;
        report.append(make('div', 'margin-top:8px;font-weight:bold', `${title} (${group.length})`));
        for (const r of group) {
          const a = make('a', 'display:block;color:#66c0f4', `${r.name || 'Mod ' + r.id}: ${describe(r)}`);
          a.href = 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + r.id;
          a.target = '_blank';
          report.append(a);
        }
      }

      const close = () => { report.remove(); report = null; };
      const start = list => () => {
        if (queue) return;
        close();
        openAll(list);
      };
      const buttons = make('div', 'display:flex;gap:6px;margin-top:14px;flex-wrap:wrap');
      if (available.length) buttons.append(makeButton(GREEN, `Download all available (${available.length})`, start(available)));
      if (current.length && current.length < available.length) {
        buttons.append(makeButton(BLUE, `Only up to date (${current.length})`, start(current)));
      }
      if (blocked) {
        buttons.append(makeButton(BLUE, 'Open Skymods', () => GM_openInTab(SKYMODS, { active: true })));
      }
      buttons.append(makeButton(GREY, 'Close', close));
      report.append(buttons);
      document.body.appendChild(report);
    }

    // --- modpack manager (only shows the current game's modpacks) ---
    function openManager() {
      if (manager) return closeManager();
      manager = make('div',
        'position:fixed;top:8%;left:50%;transform:translateX(-50%);width:520px;max-width:92vw;max-height:80vh;' +
        'overflow:auto;z-index:100000;padding:16px;background:#1b2838;color:#dfe3e6;border:1px solid #66c0f4;' +
        'border-radius:6px;box-shadow:0 8px 30px #000;font-size:14px');
      document.body.appendChild(manager);
      drawManager();
      fetchNames();
    }
    function closeManager() {
      manager.remove();
      manager = null;
    }

    function drawManager() {
      const data = loadAll();
      const g = gameData(data);
      const row = () => make('div', 'display:flex;gap:6px;align-items:center;margin-bottom:8px;flex-wrap:wrap');

      const title = make('div', 'margin-bottom:10px;font-weight:bold;color:#fff', `Modpacks for ${game.name}`);

      const top = row();
      const select = make('select', 'flex:1;padding:6px');
      for (const name of Object.keys(g.packs)) {
        const o = make('option', '', `${name} (${g.packs[name].length})`);
        o.value = name;
        o.selected = name === g.active;
        select.append(o);
      }
      select.onchange = () => change(d => { d.active = select.value; });
      top.append(select, makeButton(GREY, 'Close', closeManager));

      const askName = (titleText, value) => {
        const name = (prompt(titleText, value) || '').trim();
        if (name && Object.keys(gameData(loadAll()).packs).includes(name)) {
          alert('That name is already used.');
          return '';
        }
        return name;
      };

      const actions = row();
      actions.append(
        makeButton(BLUE, 'New', () => {
          const name = askName('Name of the new modpack:', '');
          if (name) change(d => { d.packs[name] = []; d.active = name; });
        }),
        makeButton(BLUE, 'Rename', () => {
          const name = askName('New name:', g.active);
          if (name) change(d => {
            d.packs[name] = d.packs[d.active];
            delete d.packs[d.active];
            d.active = name;
          });
        }),
        makeButton(RED, 'Delete', () => {
          if (confirm(`Delete modpack "${g.active}"?`)) change(d => {
            delete d.packs[d.active];
            if (!Object.keys(d.packs).length) d.packs['My modpack'] = [];
            d.active = Object.keys(d.packs)[0];
          });
        }),
        makeButton(GREEN, 'Download', () => downloadPack(activeMods(loadAll()))),
        makeButton(BLUE, 'Check for updates', () => checkUpdates()),
        makeButton(GREY, 'Check downloads', pickFiles)
      );

      const list = make('div');
      const mods = g.packs[g.active];
      for (const mod of mods) {
        const line = row();
        const a = make('a', 'flex:1;color:#66c0f4', mod.name || `Mod ${mod.id}`);
        a.href = 'https://steamcommunity.com/sharedfiles/filedetails/?id=' + mod.id;
        a.target = '_blank';
        line.append(a,
          makeButton(GREEN, 'Download', () => downloadPack([mod])),
          makeButton(RED, 'Remove', () => toggle(mod.id)));
        if (statuses[mod.id]) line.append(make('span', 'width:100%;font-size:12px', describe(statuses[mod.id])));
        if (updates[mod.id]) line.append(make('span', 'width:100%;font-size:12px', describeUpdate(updates[mod.id])));
        list.append(line);
      }
      if (!mods.length) list.textContent = 'No mods yet. Use the "+ Modpack" buttons to add some.';

      manager.replaceChildren(title, top, actions, list);
    }

    // --- compare the pack with the files you pick (only their names are read) ---
    function pickFiles() {
      const input = make('input');
      input.type = 'file';
      input.multiple = true;
      input.onchange = () => checkFiles([...input.files].map(f => f.name));
      input.click();
    }

    // Ignores case, spaces, punctuation and the " (1)" or "_2" added to duplicates
    const plain = name => name.toLowerCase()
      .replace(/( \(\d+\)|_\d)(?=\.[a-z0-9]+$)/, '')
      .replace(/[^\p{L}\p{N}]/gu, '');

    function checkFiles(names) {
      const found = new Set(names.map(plain));
      const mods = activeMods(loadAll());
      const missing = [], unknown = [];
      for (const mod of mods) {
        const file = GM_getValue('file_' + mod.id);
        const label = mod.name || 'Mod ' + mod.id;
        if (names.some(n => n.includes(mod.id)) || (file && found.has(plain(file)))) continue;
        if (file) missing.push({ mod, text: `${label} (${file})` });
        else unknown.push({ mod, text: label });
      }
      const done = mods.length - missing.length - unknown.length;
      let text = `${done} of ${mods.length} mods found.`;
      if (missing.length) text += '\n\nMissing:\n' + missing.map(m => m.text).join('\n');
      if (unknown.length) text += '\n\nNever opened on modsbase (file name unknown):\n' + unknown.map(m => m.text).join('\n');
      const retry = [...missing, ...unknown].map(m => m.mod);
      if (!retry.length) alert(text);
      else if (confirm(text + '\n\nDownload these again?')) downloadPack(retry);
    }

    // Look up mod titles (and game) for entries that only have an ID
    let naming = false;
    async function fetchNames() {
      if (naming) return;
      naming = true;
      const missing = activeMods(loadAll()).filter(m => !m.name);
      for (const { id } of missing) {
        if (!manager) break;
        try {
          const html = await (await fetch('https://steamcommunity.com/sharedfiles/filedetails/?id=' + id)).text();
          const page = new DOMParser().parseFromString(html, 'text/html');
          const title = page.querySelector('.workshopItemTitle')?.textContent.trim();
          const gameName = page.querySelector('.apphub_AppName')?.textContent.trim();
          if (title) change(d => {
            for (const pack of Object.values(d.packs)) {
              for (const m of pack) if (m.id === id) m.name = gameName ? `${title} [${gameName}]` : title;
            }
          });
        } catch (e) { /* keep showing the ID */ }
        await new Promise(r => setTimeout(r, 500));
      }
      naming = false;
    }

    new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('focus', () => { // pick up changes made in other tabs
      refresh();
      if (manager) drawManager();
    });
    refresh();
  }

  // ---------- ModsBase: auto-download pages, record the download, close our tab ----------

  function onFileHost() {
    const marked = location.hash.match(/^#sm=(\d+)(?:&u=(\d+))?/);
    if (marked) {
      GM_saveTab({ sm: true, id: marked[1], updated: marked[2] ? +marked[2] : 0 });
      // modsbase page addresses end in "<file name>.html"
      const file = decodeURIComponent(location.pathname.split('/').pop());
      if (file.endsWith('.html')) GM_setValue('file_' + marked[1], file.slice(0, -5));
    }

    GM_getTab(tab => {
      const ours = !!marked || !!(tab && tab.sm);
      if (!ours) return; // leave your own modsbase tabs alone

      const modId = marked ? marked[1] : tab.id;
      const modUpdated = marked ? (marked[2] ? +marked[2] : 0) : (tab.updated || 0);
      let closing = false;

      const finish = () => {
        if (closing) return;
        closing = true;
        if (modId) GM_setValue('dl_' + modId, { at: Date.now(), updated: modUpdated });
        setTimeout(() => window.close(), CLOSE_DELAY);
      };

      // Notices the final download click, made by you or by the auto-download below
      document.addEventListener('click', e => {
        const el = e.target.closest('a, button, input');
        if (!el || el.id === 'downloadbtn') return; // that one is only the first step
        if (el.matches(DOWNLOAD_SELECTOR) || /download\s*file/i.test(el.textContent || el.value)) {
          finish();
        }
      }, true);

      const isDetailPage = !!document.getElementById('downloadbtn');
      const isDownloadPage = !!document.querySelector('.dl2-zone, .dl-btn-wrap, #dl2');
      const runBoth = !isDetailPage && !isDownloadPage;

      if (isDetailPage || runBoth) {
        waitForElement('#downloadbtn.dl-ready', btn => btn.click());
      }
      if (isDownloadPage || runBoth) {
        waitForElement(DOWNLOAD_SELECTOR, a => {
          if (closing) return;
          a.click();
          finish(); // in case the click above did not reach the listener
        }, 1000, 40000);
      }
    });
  }
})();
