(function () {
  'use strict';
  var PREFIX = 'gm:';
  function getRaw(k) { return localStorage.getItem(PREFIX + k); }

  window.GM_getValue = function (k, def) {
    var raw = getRaw(k);
    return raw === null ? def : JSON.parse(raw);
  };
  window.GM_setValue = function (k, v) {
    localStorage.setItem(PREFIX + k, JSON.stringify(v));
  };
  window.GM_deleteValue = function (k) {
    localStorage.removeItem(PREFIX + k);
  };
  window.GM_setClipboard = function () {};

  window.prompt = function (msg, def) {
    var v = localStorage.getItem('mock:prompt');
    return v === null ? (def || '') : v;
  };
  window.confirm = function () {
    return localStorage.getItem('mock:confirm') !== '0';
  };
  window.alert = function (msg) {
    var arr = JSON.parse(localStorage.getItem('mock:alerts') || '[]');
    arr.push(String(msg));
    localStorage.setItem('mock:alerts', JSON.stringify(arr));
  };

  window.fetch = function (url) {
    var id = (String(url).match(/[?&]id=(\d+)/) || [])[1];
    var names = JSON.parse(localStorage.getItem('mock:modNames') || '{}');
    var info = names[id] || { title: 'Mod ' + id, game: 'Victoria 3' };
    var html = '<div class="apphub_AppName">' + info.game + '</div>' +
      '<div class="workshopItemTitle">' + info.title + '</div>';
    return Promise.resolve({ text: function () { return Promise.resolve(html); } });
  };

  function skySearchHtml(id, entry) {
    if (!entry) {
      return '<html><body><h1>Search results</h1><p>0 found for "' + id + '"</p></body></html>';
    }
    var updated = entry.updated || new Date(entry.revision || Date.now()).toISOString();
    var payload = '{\\"steamId\\":' + id + ',\\"downloadUrl\\":\\"' + entry.url +
      '\\",\\"workshopUpdatedAt\\":\\"$D' + updated + '\\"}';
    return '<html><body><h1>Workshop ID lookup</h1>' +
      '<button data-umami-event="download" data-umami-event-steam-id="' + id + '"></button>' +
      '<script>self.__next_f.push([1,"' + payload + '"])</script>' +
      '</body></html>';
  }

  window.GM_xmlhttpRequest = function (details) {
    var url = details.url;
    var log = JSON.parse(localStorage.getItem('mock:xhr') || '[]');
    log.push({ method: details.method, url: url, data: details.data || '' });
    localStorage.setItem('mock:xhr', JSON.stringify(log));

    setTimeout(function () {
      try {
        if (url.indexOf('api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails') !== -1) {
          var data = details.data || '';
          var re = /publishedfileids(?:%5B|\[)\d+(?:%5D|\])=(\d+)/g;
          var ids = [];
          var m;
          while ((m = re.exec(data))) ids.push(m[1]);
          var times = JSON.parse(localStorage.getItem('mock:steamTimes') || '{}');
          var list = ids.map(function (id) {
            return { publishedfileid: id, time_updated: times[id] || 0 };
          });
          details.onload({ status: 200, responseText: JSON.stringify({ response: { publishedfiledetails: list } }) });
        } else if (/^https?:\/\/(www\.)?(beta\.)?skymods\.io\/search\?/.test(url)) {
          if (localStorage.getItem('mock:skyBlocked') === '1') {
            details.onload({ status: 403, responseText: '<html><head><title>Just a moment...</title></head><body>challenge</body></html>' });
            return;
          }
          var sid = new URL(url).searchParams.get('q');
          var sky = JSON.parse(localStorage.getItem('mock:skymods') || '{}');
          details.onload({ status: 200, responseText: skySearchHtml(sid, sky[sid]) });
        } else {
          details.onload({ status: 404, responseText: '' });
        }
      } catch (e) {
        if (details.onerror) details.onerror(e);
      }
    }, 0);
  };

  window.GM_openInTab = function (url) {
    var arr = JSON.parse(localStorage.getItem('mock:openedTabs') || '[]');
    arr.push(url);
    localStorage.setItem('mock:openedTabs', JSON.stringify(arr));
    // simulate the real Skymods tab scraping the search page and reporting back
    var m = String(url).match(/#smjob=([^&]+)&id=(\d+)/);
    if (m) {
      var jobId = decodeURIComponent(m[1]);
      setTimeout(function () {
        window.GM_setValue('skyres_' + jobId, {
          url: 'https://modsbase.com/files/ModB.zip.html',
          revision: Date.parse('2023-11-15T23:59:00Z')
        });
      }, 120);
    }
  };

  window.GM_saveTab = function (obj) {
    sessionStorage.setItem(PREFIX + 'tab', JSON.stringify(obj));
  };
  window.GM_getTab = function (cb) {
    var t = null;
    try { t = JSON.parse(sessionStorage.getItem(PREFIX + 'tab')); } catch (e) {}
    cb(t);
  };

  window.close = function () {
    localStorage.setItem('mock:closed', '1');
    var clickAt = +(localStorage.getItem('mock:finalClickAt') || 0);
    document.documentElement.setAttribute('data-closed', '1');
    document.documentElement.setAttribute('data-close-delay', String(clickAt ? Date.now() - clickAt : -1));
    var ev = document.createElement('div');
    ev.id = 'close-called';
    ev.textContent = 'close() called';
    document.body.appendChild(ev);
  };
})();
