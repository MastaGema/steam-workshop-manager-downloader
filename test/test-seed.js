(function () {
  'use strict';
  var seed = new URLSearchParams(location.search).get('seed');
  if (!seed) return;
  if (localStorage.getItem('seeded:' + seed)) return;
  localStorage.setItem('seeded:' + seed, '1');

  function set(k, v) { localStorage.setItem('gm:' + k, JSON.stringify(v)); }

  if (seed === 'legacy') {
    // old single-list format from the previous version of the script
    set('modpacks', { active: 'My modpack', packs: { 'My modpack': [{ id: '111', name: 'Mod A' }] } });
    localStorage.setItem('mock:steamTimes', JSON.stringify({ 111: 1700000000, 222: 1700000000, 333: 1700000000 }));
    localStorage.setItem('mock:modNames', JSON.stringify({
      111: { title: 'Mod A', game: 'Victoria 3' },
      222: { title: 'Mod B', game: 'Victoria 3' },
      333: { title: 'Mod C', game: 'Europa Universalis V' }
    }));
  }

  if (seed === 'blocked') {
    set('modpacks', {
      games: {
        app_529340: {
          name: 'Victoria 3',
          active: 'My modpack',
          packs: { 'My modpack': [{ id: '222', name: 'Mod B' }] }
        }
      }
    });
    localStorage.setItem('mock:steamTimes', JSON.stringify({ 222: 1700005000 }));
    localStorage.setItem('mock:skyBlocked', '1');
    localStorage.setItem('mock:modNames', JSON.stringify({ 222: { title: 'Mod B', game: 'Victoria 3' } }));
  }

  if (seed === 'direct') {
    localStorage.setItem('mock:steamTimes', JSON.stringify({ 222: 1700005000 }));
    localStorage.setItem('mock:skyBlocked', '1');
    localStorage.setItem('mock:modNames', JSON.stringify({ 222: { title: 'Mod B', game: 'Victoria 3' } }));
  }

  if (seed === 'cards') {
    // 111 is already in the modpack and was downloaded at its newest version,
    // 222 is not in the modpack and got a Steam update after it was downloaded
    set('modpacks', {
      games: {
        app_529340: {
          name: 'Victoria 3',
          active: 'My modpack',
          packs: { 'My modpack': [{ id: '111', name: 'Mod A' }] }
        }
      }
    });
    set('dl_111', { at: Date.parse('2026-12-01T00:00:00Z'), updated: 1700000000 });
    set('dl_222', { at: Date.parse('2026-12-01T00:00:00Z'), updated: 1700000000 });
    set('steamTs', { 111: 1700000000, 222: 1700005000 });
    localStorage.setItem('mock:steamTimes', JSON.stringify({ 111: 1700000000, 222: 1700005000 }));
    localStorage.setItem('mock:skyBlocked', '1');
    localStorage.setItem('mock:modNames', JSON.stringify({
      111: { title: 'Mod A', game: 'Victoria 3' },
      222: { title: 'Mod B', game: 'Victoria 3' }
    }));
  }

  if (seed === 'updates') {
    set('modpacks', {
      games: {
        app_529340: {
          name: 'Victoria 3',
          active: 'My modpack',
          packs: {
            'My modpack': [
              { id: '111', name: 'Mod A' },
              { id: '222', name: 'Mod B' },
              { id: '333', name: 'Mod New' },
              { id: '444', name: 'Mod Untracked' }
            ]
          }
        }
      }
    });
    // 111 and 222 were downloaded on 2026-12-01; 222 has a newer Steam update since then
    set('dl_111', { at: Date.parse('2026-12-01T00:00:00Z'), updated: 1700000000 });
    set('dl_222', { at: Date.parse('2026-12-01T00:00:00Z'), updated: 1700000000 });
    set('file_444', 'OldMod.zip'); // downloaded by the old script, no version recorded
    localStorage.setItem('mock:steamTimes', JSON.stringify({
      111: 1700000000, 222: 1700005000, 333: 1700000000, 444: 1700000000
    }));
    localStorage.setItem('mock:skymods', JSON.stringify({
      222: { updated: '2023-11-15T23:59:00.000Z', url: 'https://modsbase.com/files/ModB.zip.html' }
    }));
    localStorage.setItem('mock:modNames', JSON.stringify({
      111: { title: 'Mod A', game: 'Victoria 3' },
      222: { title: 'Mod B', game: 'Victoria 3' },
      333: { title: 'Mod New', game: 'Victoria 3' },
      444: { title: 'Mod Untracked', game: 'Victoria 3' }
    }));
  }
})();
