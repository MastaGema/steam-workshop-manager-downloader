(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  const TEST = q.get('test');
  if (!TEST) return;

  function reportError(err, kind) {
    const pre = document.createElement('pre');
    pre.id = 'driver-error';
    pre.textContent = (kind || 'error') + ': ' + ((err && err.stack) || err);
    document.body.appendChild(pre);
  }
  window.addEventListener('error', e => reportError(e.error || e.message, 'error'));
  window.addEventListener('unhandledrejection', e => reportError(e.reason, 'unhandledrejection'));

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const gm = k => { const r = localStorage.getItem('gm:' + k); return r === null ? null : JSON.parse(r); };
  const mock = k => { const r = localStorage.getItem('mock:' + k); return r === null ? null : JSON.parse(r); };
  const layer = z => [...document.body.children].find(el => el.tagName === 'DIV' && el.style.zIndex === String(z));
  const panel = () => layer(99999);
  const manager = () => layer(100000);
  const report = () => layer(100001);
  const panelBtn = part => [...(panel() ? panel().querySelectorAll('button') : [])].find(b => b.textContent.includes(part));
  const allBtn = (text, exact) => [...document.querySelectorAll('button')].find(b =>
    exact ? b.textContent.trim() === text : b.textContent.includes(text));
  const reportBtn = text => [...(report() ? report().querySelectorAll('button') : [])].find(b => b.textContent.includes(text));

  const GREEN_RGB = 'rgb(92, 126, 16)', AMBER_RGB = 'rgb(176, 125, 26)';
  const collectSquares = () => [...document.querySelectorAll('button[data-sm-add], button[data-sm-dl]')].map(el => ({
    el,
    id: el.dataset.smAdd || el.dataset.smDl,
    kind: el.dataset.smAdd ? 'add' : 'dl',
    text: el.textContent,
    bg: getComputedStyle(el).backgroundColor,
    title: el.title,
    absolute: getComputedStyle(el).position === 'absolute' ||
      getComputedStyle(el.parentElement).position === 'absolute',
    inCard: !!el.closest('.workshopItem, .collectionItem, .Panel'),
    inSubscribe: !!el.closest('.game_area_purchase_game'),
    inPanel: !!el.closest('div[style*="position:fixed"]')
  }));

  function finish(fails, info, test) {
    const payload = { test: test || TEST, ok: fails.length === 0, fails, info };
    const pre = document.createElement('pre');
    pre.id = 'result';
    pre.textContent = JSON.stringify(payload);
    document.body.appendChild(pre);
    document.documentElement.setAttribute('data-test-done', '1');
  }

  async function waitFor(fn, timeout) {
    const end = Date.now() + (timeout || 5000);
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(50);
    }
    return null;
  }

  if (TEST === 'gameA_add') {
    (async () => {
      const fails = [], info = {};
      await sleep(100);
      info.initialPanel = panelBtn('Download "')?.textContent;
      if (info.initialPanel !== 'Download "My modpack" (1)') fails.push('legacy pack not migrated into game A: ' + info.initialPanel);

      const single = panelBtn('Add to modpack');
      info.initialSingle = single?.textContent;
      if (!single || info.initialSingle !== '+ Add to modpack') fails.push('mod 222 should not be in pack yet: ' + info.initialSingle);
      single.click();
      await sleep(150);
      info.afterAddPanel = panelBtn('Download "')?.textContent;
      if (info.afterAddPanel !== 'Download "My modpack" (2)') fails.push('count should be 2 after add: ' + info.afterAddPanel);
      if (!panelBtn('In modpack')) fails.push('toggle button should switch to In modpack');

      panelBtn('Manage modpacks').click();
      await sleep(200);
      await sleep(1300); // let fetchNames fill names
      info.managerTitle = manager()?.textContent.slice(0, 120);
      if (!manager() || !manager().textContent.includes('Modpacks for Victoria 3')) fails.push('manager should be scoped to Victoria 3');
      info.options = [...(manager()?.querySelectorAll('select option') || [])].map(o => o.textContent);
      if (!info.options.includes('My modpack (2)')) fails.push('manager should show My modpack (2): ' + JSON.stringify(info.options));
      info.managerMods = manager()?.textContent;
      if (!info.managerMods.includes('Mod A')) fails.push('Mod A missing in manager');
      if (!info.managerMods.includes('Mod B [Victoria 3]')) fails.push('Mod B name not fetched: ' + info.managerMods);

      localStorage.setItem('mock:prompt', 'Second Pack');
      allBtn('New', true).click();
      await sleep(200);
      info.options2 = [...(manager()?.querySelectorAll('select option') || [])].map(o => o.textContent);
      if (!info.options2.includes('Second Pack (0)')) fails.push('new pack not created: ' + JSON.stringify(info.options2));
      info.panelAfterNew = panelBtn('Download "')?.textContent;
      if (info.panelAfterNew !== 'Download "Second Pack" (0)') fails.push('new pack should become active: ' + info.panelAfterNew);

      const sel = manager().querySelector('select');
      sel.value = 'My modpack';
      sel.dispatchEvent(new Event('change'));
      await sleep(200);
      info.panelBack = panelBtn('Download "')?.textContent;
      if (info.panelBack !== 'Download "My modpack" (2)') fails.push('switch back failed: ' + info.panelBack);

      const st = gm('modpacks');
      info.storage = st;
      const ga = st && st.games && st.games.app_529340;
      if (!ga) fails.push('storage has no app_529340 entry');
      else {
        if (ga.packs['My modpack'].length !== 2) fails.push('game A My modpack should have 2 mods');
        if (!ga.packs['Second Pack'] || ga.packs['Second Pack'].length !== 0) fails.push('game A Second Pack missing');
        if (st.games.app_3450310) fails.push('game B should not exist yet');
      }
      finish(fails, info);
    })();
  }

  if (TEST === 'gameB') {
    (async () => {
      const fails = [], info = {};
      await sleep(100);
      info.initialPanel = panelBtn('Download "')?.textContent;
      if (info.initialPanel !== 'Download "My modpack" (0)') fails.push('game B should start with its own empty pack: ' + info.initialPanel);
      const single = panelBtn('Add to modpack');
      if (!single) fails.push('add button missing');
      else single.click();
      await sleep(150);
      info.afterAdd = panelBtn('Download "')?.textContent;
      if (info.afterAdd !== 'Download "My modpack" (1)') fails.push('game B count should be 1: ' + info.afterAdd);

      panelBtn('Manage modpacks').click();
      await sleep(1500);
      info.managerText = manager()?.textContent.slice(0, 200);
      if (!manager() || !manager().textContent.includes('Modpacks for Europa Universalis V')) fails.push('manager should be scoped to EU V');
      info.options = [...(manager()?.querySelectorAll('select option') || [])].map(o => o.textContent);
      if (!info.options.includes('My modpack (1)')) fails.push('game B options wrong: ' + JSON.stringify(info.options));
      if (info.options.includes('Second Pack')) fails.push('game A packs leaked into game B');

      const st = gm('modpacks');
      info.storage = st;
      const ga = st.games.app_529340, gb = st.games.app_3450310;
      if (!gb) fails.push('storage has no app_3450310');
      else if (gb.packs['My modpack'].map(m => m.id).join(',') !== '333') fails.push('game B pack contents wrong');
      if (!ga || ga.packs['My modpack'].length !== 2) fails.push('game A pack was modified by game B');
      if (!ga.packs['Second Pack']) fails.push('game A Second Pack lost');
      finish(fails, info);
    })();
  }

  if (TEST === 'gameA_check') {
    (async () => {
      const fails = [], info = {};
      await sleep(100);
      info.panel = panelBtn('Download "')?.textContent;
      if (info.panel !== 'Download "My modpack" (2)') fails.push('game A pack should still have 2 mods: ' + info.panel);
      const single = panelBtn('In modpack');
      if (!single) fails.push('mod 111 should be marked in modpack for game A');
      panelBtn('Manage modpacks').click();
      await sleep(300);
      if (!manager() || !manager().textContent.includes('Modpacks for Victoria 3')) fails.push('manager not scoped to Victoria 3');
      info.options = [...(manager()?.querySelectorAll('select option') || [])].map(o => o.textContent);
      if (!info.options.includes('My modpack (2)')) fails.push('options wrong: ' + JSON.stringify(info.options));
      finish(fails, info);
    })();
  }

  if (TEST === 'updates_flow') {
    (async () => {
      const fails = [], info = {};
      await sleep(150);
      if (report()) fails.push('a report opened automatically without clicking');
      info.xhrBeforeClick = mock('xhr') || [];
      if (info.xhrBeforeClick.length !== 0) fails.push('network checks ran without clicking: ' + JSON.stringify(info.xhrBeforeClick));
      const check = panelBtn('Check for updates');
      if (!check) fails.push('no Check for updates button in panel');

      check.click();
      const r1 = await waitFor(() => report() && report().querySelector('h3')?.textContent.includes('Updates for') && report(), 6000);
      if (!r1) { fails.push('update report did not open'); return finish(fails, info); }
      info.report1 = r1.textContent;
      const req = [
        'Updates for "My modpack" (Victoria 3)',
        '4 mods checked: 1 updated, 1 not downloaded, 1 untracked, 1 up to date.',
        'Updated since last download (1)',
        'Mod B: UPDATE available (Steam 2023-11-14, last download 2026-12-01)',
        'Not downloaded yet (1)',
        'Mod New: Not downloaded yet',
        'Downloaded before version tracking (1)',
        'Mod Untracked: Downloaded before version tracking'
      ];
      for (const part of req) if (!info.report1.includes(part)) fails.push('update report missing: ' + part);
      if (info.report1.includes('Could not check')) fails.push('unexpected could-not-check group');
      info.reportButtons = [...r1.querySelectorAll('button')].map(b => b.textContent);
      if (!info.reportButtons.includes('Download updates (1)')) fails.push('missing Download updates (1) button');
      if (!info.reportButtons.includes('Download new / untracked (2)')) fails.push('missing Download new/untracked button');
      info.xhrAfterCheck = mock('xhr') || [];
      if (!info.xhrAfterCheck.some(x => x.url.includes('GetPublishedFileDetails') && x.data.includes('itemcount=4'))) {
        fails.push('expected one batched Steam API request for 4 mods');
      }
      if (info.xhrAfterCheck.some(x => x.url.includes('skymods.io'))) {
        fails.push('update check should not scrape Skymods, only Steam API');
      }

      reportBtn('Download updates (1)').click();
      const r2 = await waitFor(() => report() && report().querySelector('h3')?.textContent.includes('mods available') && report(), 8000);
      if (!r2) { fails.push('Skymods check report did not open after Download updates'); return finish(fails, info); }
      info.report2 = r2.textContent;
      if (!info.report2.includes('1 of 1 mods available')) fails.push('expected 1 of 1 mods available: ' + info.report2);
      if (info.report2.includes('Older version')) fails.push('unexpected older-version group');
      reportBtn('Download all available (1)').click();
      await sleep(200);
      info.opened = mock('openedTabs');
      if (!info.opened || info.opened.length !== 1 || info.opened[0] !== 'https://modsbase.com/files/ModB.zip.html#sm=222&u=1700005000') {
        fails.push('unexpected opened tab URL: ' + JSON.stringify(info.opened));
      }
      await sleep(4600);
      info.panelAfter = panelBtn('Download "')?.textContent;
      if (info.panelAfter !== 'Download "My modpack" (4)') fails.push('panel label not restored: ' + info.panelAfter);
      info.xhrLog = mock('xhr') || [];
      if (!info.xhrLog.some(x => x.method === 'GET' && x.url.includes('skymods.io/search?q=222'))) fails.push('Skymods was not checked for mod 222');
      const dlBeforeFinal = gm('dl_222');
      if (!dlBeforeFinal || dlBeforeFinal.updated !== 1700000000) {
        fails.push('dl_222 should keep the old download timestamp until the ModsBase final click: ' + JSON.stringify(dlBeforeFinal));
      }
      finish(fails, info);
    })();
  }

  if (TEST === 'mb_detail') {
    // ModsBase detail page opened by the script: URL has #sm=222&u=1700005000
    const btn = document.getElementById('downloadbtn');
    const file = gm('file_222');
    const tab = (() => { try { return JSON.parse(sessionStorage.getItem('gm:tab')); } catch (e) { return null; } })();
    btn.addEventListener('click', () => {
      const n = (+(localStorage.getItem('mock:detailClicks') || 0)) + 1;
      localStorage.setItem('mock:detailClicks', String(n));
      localStorage.setItem('mock:detailPre', JSON.stringify({ file, tab }));
      setTimeout(() => { location.href = '/download/ModB.zip.html?test=mb_download'; }, 150);
    });
  }

  if (TEST === 'mb_download') {
    (async () => {
      const fails = [], info = {};
      const a = document.querySelector('.dl2-btn');
      const clicks = [];
      a.addEventListener('click', e => {
        e.preventDefault();
        clicks.push(a.getAttribute('href'));
        localStorage.setItem('mock:finalClicks', JSON.stringify(clicks));
        if (!localStorage.getItem('mock:finalClickAt')) localStorage.setItem('mock:finalClickAt', String(Date.now()));
      });
      const closed = await waitFor(() => document.documentElement.getAttribute('data-closed') === '1', 12000);
      if (!closed) fails.push('tab was never closed');
      info.closed = !!closed;
      info.closeDelay = document.documentElement.getAttribute('data-close-delay');
      info.detailPre = mock('detailPre');
      info.detailClicks = +(localStorage.getItem('mock:detailClicks') || 0);
      info.finalClicks = mock('finalClicks');
      info.dl = gm('dl_222');
      info.file = gm('file_222');

      if (!info.detailPre) fails.push('detail page driver data missing');
      else {
        if (info.detailPre.file !== 'ModB.zip') fails.push('file_222 not recorded on detail page: ' + info.detailPre.file);
        if (!info.detailPre.tab || info.detailPre.tab.sm !== true || info.detailPre.tab.id !== '222' || info.detailPre.tab.updated !== 1700005000) {
          fails.push('tab state not saved across navigation: ' + JSON.stringify(info.detailPre.tab));
        }
      }
      if (info.detailClicks !== 1) fails.push('ready button should be auto-clicked once, got ' + info.detailClicks);
      if (!info.finalClicks || info.finalClicks.length !== 1 || info.finalClicks[0] !== '/actual/ModB.zip') {
        fails.push('final download link not auto-clicked: ' + JSON.stringify(info.finalClicks));
      }
      if (info.file !== 'ModB.zip') fails.push('file_222 missing on download page: ' + info.file);
      if (!info.dl || info.dl.updated !== 1700005000 || !(info.dl.at > 0)) fails.push('dl_222 not recorded correctly: ' + JSON.stringify(info.dl));
      if (info.closeDelay !== null && +info.closeDelay < 7000) fails.push('tab closed too early after download click: ' + info.closeDelay + 'ms');
      finish(fails, info);
    })();
  }

  if (TEST === 'mb_unmarked') {
    (async () => {
      const fails = [], info = {};
      let btnClicks = 0, linkClicks = 0;
      document.getElementById('downloadbtn').addEventListener('click', () => { btnClicks++; });
      document.querySelector('.dl2-btn').addEventListener('click', e => { e.preventDefault(); linkClicks++; });
      await sleep(1800);
      info.btnClicks = btnClicks;
      info.linkClicks = linkClicks;
      info.closed = document.documentElement.getAttribute('data-closed');
      info.keys = Object.keys(localStorage).filter(k => k.startsWith('gm:'));
      if (btnClicks || linkClicks) fails.push('unmarked tab was auto-clicked: ' + btnClicks + '/' + linkClicks);
      if (info.closed) fails.push('unmarked tab was closed');
      if (info.keys.length) fails.push('unmarked tab touched GM storage: ' + JSON.stringify(info.keys));
      finish(fails, info);
    })();
  }

  if (TEST === 'blocked_flow') {
    (async () => {
      const fails = [], info = {};
      await sleep(100);
      const dl = panelBtn('Download this mod');
      if (!dl) { fails.push('Download this mod button missing'); return finish(fails, info); }
      dl.click();
      const r = await waitFor(() => report() && report().querySelector('h3')?.textContent.includes('mods available') && report(), 8000);
      if (!r) { fails.push('report did not open after blocked direct request'); return finish(fails, info); }
      info.report = r.textContent;
      if (!info.report.includes('1 of 1 mods available')) fails.push('expected 1 of 1 available after tab fallback: ' + info.report);
      if (info.report.includes('Cloudflare')) fails.push('should not show blocked warning when fallback succeeded: ' + info.report);
      const b = reportBtn('Download all available (1)');
      if (!b) { fails.push('Download all available button missing'); return finish(fails, info); }
      b.click();
      await sleep(250);
      info.opened = mock('openedTabs') || [];
      if (!info.opened.some(u => u.startsWith('https://skymods.io/search?q=222#smjob='))) {
        fails.push('fallback Skymods tab was not opened: ' + JSON.stringify(info.opened));
      }
      if (!info.opened.some(u => u === 'https://modsbase.com/files/ModB.zip.html#sm=222&u=1700005000')) {
        fails.push('modsbase tab URL wrong: ' + JSON.stringify(info.opened));
      }
      await sleep(4400);
      info.remainingJobs = Object.keys(localStorage).filter(k => k.startsWith('gm:skyres_'));
      if (info.remainingJobs.length) fails.push('job result not cleaned up: ' + JSON.stringify(info.remainingJobs));
      info.xhr = mock('xhr') || [];
      if (!info.xhr.some(x => x.url.includes('skymods.io/search?q=222'))) fails.push('direct request was not attempted first');
      finish(fails, info);
    })();
  }

  if (TEST === 'sky_job') {
    (async () => {
      const fails = [], info = {};
      const res = await waitFor(() => gm('skyres_job-123'), 3000);
      info.result = res;
      if (!res) fails.push('job result not written');
      else {
        if (res.missing) fails.push('unexpected missing result');
        if (res.url !== 'https://modsbase.com/files/ModB.zip.html') fails.push('bad url: ' + res.url);
        if (typeof res.revision !== 'number') fails.push('revision is not a number: ' + res.revision);
        else if (new Date(res.revision).toISOString().slice(0, 10) !== '2023-11-15') fails.push('revision date wrong: ' + new Date(res.revision).toISOString());
      }
      await sleep(600);
      info.closedBeforeAck = document.documentElement.getAttribute('data-closed');
      if (res && info.closedBeforeAck === '1') fails.push('Skymods tab closed before the Steam tab acknowledged the result');
      if (res) GM_setValue('skyack_job-123', 1);
      const closed = await waitFor(() => document.documentElement.getAttribute('data-closed') === '1', 3000);
      info.closed = !!closed;
      if (!closed) fails.push('Skymods tab was not closed after the result was acknowledged');
      finish(fails, info);
    })();
  }

  if (TEST === 'sky_job_missing') {
    (async () => {
      const fails = [], info = {};
      const res = await waitFor(() => gm('skyres_job-456'), 3000);
      info.result = res;
      if (!res) fails.push('job result not written for a missing mod');
      else if (!res.missing) fails.push('expected a missing result, got: ' + JSON.stringify(res));
      if (res) GM_setValue('skyack_job-456', 1);
      const closed = await waitFor(() => document.documentElement.getAttribute('data-closed') === '1', 3000);
      if (!closed) fails.push('Skymods tab was not closed after the missing result was acknowledged');
      finish(fails, info);
    })();
  }

  if (TEST === 'direct_flow') {
    (async () => {
      const fails = [], info = {};
      await sleep(150);
      const btn = panelBtn('Direct download');
      if (!btn) { fails.push('Direct download button missing on mod page'); return finish(fails, info); }
      btn.click();
      const opened = await waitFor(() => {
        const arr = mock('openedTabs') || [];
        return arr.some(u => u.includes('modsbase.com')) ? arr : null;
      }, 8000);
      info.opened = opened;
      if (!opened) fails.push('direct download did not open ModsBase');
      else {
        if (!opened.some(u => u.startsWith('https://skymods.io/search?q=222#smjob='))) {
          fails.push('Skymods fallback tab was not opened: ' + JSON.stringify(opened));
        }
        if (!opened.includes('https://modsbase.com/files/ModB.zip.html#sm=222&u=1700005000')) {
          fails.push('ModsBase URL wrong: ' + JSON.stringify(opened));
        }
      }
      await sleep(200);
      if (report()) fails.push('direct download should not open the report on success');
      info.cardSquares = document.querySelectorAll('button[data-sm-add], button[data-sm-dl]').length;
      if (info.cardSquares !== 2) fails.push('mod page should get one square pair, got ' + info.cardSquares);
      if (!document.querySelector('.game_area_purchase_game > .sm-squares')) fails.push('square pair not in the subscribe box');
      if (panelBtn('Check versions')) fails.push('a single mod page should not get the page version button');
      info.label = panelBtn('Download "')?.textContent;
      if (info.label !== 'Download "My modpack" (0)') fails.push('direct download should not add mod to modpack: ' + info.label);
      finish(fails, info);
    })();
  }

  if (TEST === 'browse_panel') {
    (async () => {
      const fails = [], info = {};
      await sleep(200);
      const squares = collectSquares();
      info.squares = squares.map(({ el, ...s }) => s);
      if (document.querySelectorAll('button[data-sm-id]').length) fails.push('old wide card buttons are back');
      if (squares.length !== 4) fails.push('expected 4 card squares (2 per card), got ' + squares.length);
      if (squares.some(s => s.absolute)) fails.push('a card square is absolutely positioned over the card: ' + JSON.stringify(squares));
      if (squares.some(s => !s.inCard)) fails.push('a square is not inside its card: ' + JSON.stringify(squares.map(({ el, ...s }) => s)));
      if (squares.some(s => s.inPanel)) fails.push('a card square ended up inside the floating panel');
      const byId = {};
      for (const s of squares) (byId[s.id] = byId[s.id] || {})[s.kind] = s;

      // card 111 is in the modpack and downloaded at the newest version, card 222 is neither
      if (byId['111']?.add?.text !== '✓') fails.push('111 should show an in-modpack check: ' + JSON.stringify(byId['111']?.add));
      if (byId['222']?.add?.text !== '+') fails.push('222 should show a plus: ' + JSON.stringify(byId['222']?.add));
      if (byId['111']?.dl?.text !== '✓' || byId['111']?.dl?.bg !== GREEN_RGB) fails.push('111 should be a green newest-version check: ' + JSON.stringify(byId['111']?.dl));
      if (byId['222']?.dl?.text !== '↻' || byId['222']?.dl?.bg !== AMBER_RGB) fails.push('222 should be an amber outdated download: ' + JSON.stringify(byId['222']?.dl));
      if (!(byId['222']?.dl?.title || '').includes('newer one is on Steam')) fails.push('222 tooltip missing: ' + byId['222']?.dl?.title);

      const ver = panelBtn('Check versions');
      info.verLabel = ver?.textContent;
      if (info.verLabel !== 'Check versions (2)') fails.push('version button wrong: ' + info.verLabel);
      ver.click();
      await sleep(400);
      info.verXhr = (mock('xhr') || []).filter(x => x.url.includes('GetPublishedFileDetails'));
      if (!info.verXhr.some(x => x.data.includes('itemcount=2'))) fails.push('version check did not batch both mods: ' + JSON.stringify(info.verXhr));

      byId['222'].dl.el.click();
      const opened = await waitFor(() => {
        const arr = mock('openedTabs') || [];
        return arr.some(u => u.includes('modsbase.com')) ? arr : null;
      }, 14000);
      info.opened = opened;
      if (!opened) fails.push('browse card download did not open both ModsBase tabs');
      else {
        if (!opened.includes('https://modsbase.com/files/ModB.zip.html#sm=222&u=1700005000')) {
          fails.push('missing ModsBase tab for 222: ' + JSON.stringify(opened));
        }
        if (!opened.some(u => u.startsWith('https://skymods.io/search?q=222#smjob='))) {
          fails.push('missing Skymods fallback tab for 222: ' + JSON.stringify(opened));
        }
      }
      await sleep(200);
      if (report()) fails.push('unexpected report on direct card download');

      byId['111'].add.el.click();
      await sleep(250);
      info.panelAfterRemove = panelBtn('Download "')?.textContent;
      if (info.panelAfterRemove !== 'Download "My modpack" (0)') fails.push('card plus/minus did not update the pack: ' + info.panelAfterRemove);
      const after = collectSquares().find(s => s.kind === 'add' && s.id === '111');
      if (after?.text !== '+') fails.push('111 square should flip back to plus: ' + JSON.stringify(after));

      panelBtn('Add visible mods').click();
      await sleep(250);
      info.panelAfterAdd = panelBtn('Download "')?.textContent;
      if (info.panelAfterAdd !== 'Download "My modpack" (2)') fails.push('add visible mods did not fill the pack: ' + info.panelAfterAdd);
      finish(fails, info);
    })();
  }

  if (TEST === 'browse_legacy') {
    (async () => {
      const fails = [], info = {};
      await sleep(250);
      const squares = collectSquares();
      info.squares = squares.map(({ el, ...s }) => s);
      if (squares.length !== 4) fails.push('old card markup should still get 4 squares, got ' + squares.length);
      if (squares.some(s => s.absolute || !s.inCard)) fails.push('legacy squares misplaced: ' + JSON.stringify(info.squares));
      const byId = {};
      for (const s of squares) (byId[s.id] = byId[s.id] || {})[s.kind] = s;
      if (byId['111']?.add?.text !== '✓') fails.push('111 should be marked as in the modpack');
      if (byId['222']?.dl?.text !== '↻' || byId['222']?.dl?.bg !== AMBER_RGB) fails.push('222 should be amber outdated: ' + JSON.stringify(byId['222']?.dl));
      if (panelBtn('Check versions')?.textContent !== 'Check versions (2)') fails.push('version button wrong on legacy markup: ' + panelBtn('Check versions')?.textContent);
      finish(fails, info);
    })();
  }

  if (TEST === 'modpage_squares') {
    (async () => {
      const fails = [], info = {};
      await sleep(250);
      const squares = collectSquares();
      info.squares = squares.map(({ el, ...s }) => s);
      if (squares.length !== 2) fails.push('expected one square pair on a mod page, got ' + squares.length);
      if (!squares.every(s => s.inSubscribe)) fails.push('pair is not inside the Subscribe to download box');
      if (squares.some(s => s.absolute)) fails.push('subscribe box squares are absolutely positioned');
      const byId = {};
      for (const s of squares) (byId[s.id] = byId[s.id] || {})[s.kind] = s;
      if (byId['111']?.add?.text !== '✓') fails.push('111 should show an in-modpack check: ' + JSON.stringify(byId['111']?.add));
      if (byId['111']?.dl?.text !== '✓' || byId['111']?.dl?.bg !== GREEN_RGB) fails.push('111 should be a green newest-version check: ' + JSON.stringify(byId['111']?.dl));
      if (panelBtn('Check versions')) fails.push('a mod page should not get the page version button');

      byId['111'].add.el.click();
      await sleep(250);
      info.label = panelBtn('Download "')?.textContent;
      if (info.label !== 'Download "My modpack" (0)') fails.push('subscribe box plus/minus did not update the pack: ' + info.label);
      const after = collectSquares().find(s => s.kind === 'add');
      if (after?.text !== '+') fails.push('subscribe box square should flip back to plus: ' + JSON.stringify(after));

      byId['111'].dl.el.click();
      const opened = await waitFor(() => {
        const arr = mock('openedTabs') || [];
        return arr.some(u => u.startsWith('https://skymods.io/search?q=111#smjob=')) ? arr : null;
      }, 12000);
      info.opened = opened;
      if (!opened) fails.push('subscribe box download square did not start a Skymods job');
      finish(fails, info);
    })();
  }

  if (TEST === 'collection_flow') {
    (async () => {
      const fails = [], info = {};
      await sleep(250);
      const btn = panelBtn('Direct download collection');
      info.btn = btn?.textContent;
      if (info.btn !== 'Direct download collection (2)') fails.push('collection direct button wrong/missing: ' + info.btn);
      info.overlayBtns = document.querySelectorAll('button[data-sm-id]').length;
      if (info.overlayBtns !== 0) fails.push('old wide card buttons are back: ' + info.overlayBtns);
      const squares = collectSquares();
      info.squares = squares.map(s => s.id + ':' + s.kind + ':' + s.text);
      if (squares.length !== 4) fails.push('expected 2 card squares per collection item, got ' + squares.length);
      if (squares.some(s => s.absolute)) fails.push('card squares overlap the card art');
      if (!squares.every(s => s.inCard)) fails.push('card squares are not inside the collection items');
      if (!panelBtn('Add whole collection')) fails.push('missing add whole collection button');
      if (!panelBtn('Check versions')) fails.push('missing check versions button on a collection page');
      if (!btn) return finish(fails, info);
      btn.click();
      const opened = await waitFor(() => {
        const arr = mock('openedTabs') || [];
        return arr.filter(u => u.includes('modsbase.com')).length >= 2 ? arr : null;
      }, 14000);
      info.opened = opened;
      if (!opened) fails.push('collection direct download did not open both ModsBase tabs');
      else {
        if (!opened.includes('https://modsbase.com/files/ModB.zip.html#sm=111&u=1700000000')) {
          fails.push('missing ModsBase tab for 111: ' + JSON.stringify(opened));
        }
        if (!opened.includes('https://modsbase.com/files/ModB.zip.html#sm=222&u=1700005000')) {
          fails.push('missing ModsBase tab for 222: ' + JSON.stringify(opened));
        }
        if (!opened.some(u => u.startsWith('https://skymods.io/search?q=111#smjob='))) {
          fails.push('missing Skymods fallback tab for 111: ' + JSON.stringify(opened));
        }
        if (!opened.some(u => u.startsWith('https://skymods.io/search?q=222#smjob='))) {
          fails.push('missing Skymods fallback tab for 222: ' + JSON.stringify(opened));
        }
      }
      finish(fails, info);
    })();
  }
})();
