/* المخزن ومسافة الطريق — سطر واحد في الإعدادات، وسطر واحد على السايت.
   المسافة مسافة طريق من OpenStreetMap/OSRM (مش خط مستقيم). لو مفيش موقع
   للسايت مفيش أي رقم، ومفيش تخمين. */
(function () {
  'use strict';
  var WH = { lat: 30.912605, lng: 30.575929, label: 'محطة صفط الملوك، البحيرة' };
  var OSRM = 'https://router.project-osrm.org/route/v1/driving/';

  function st() { return window.S; }
  function wh() {
    try {
      var s = st();
      if (!s.settings) s.settings = {};
      if (!s.settings.warehouse) s.settings.warehouse = WH;
      if (!s.siteLocs) s.siteLocs = {};
      return s.settings.warehouse;
    } catch (e) { return WH; }
  }
  function saveIt() { try { save(); } catch (e) {} }
  function maps(lat, lng) { return 'https://maps.google.com/?q=' + lat + ',' + lng; }
  function km(m) { return m / 1000; }
  function fmt(k) { if (k == null || !isFinite(k)) return ''; return (k < 10 ? k.toFixed(1) : String(Math.round(k))) + ' كم'; }

  function parseLoc(text) {
    if (!text) return null;
    var t = String(text).trim(), m;
    if ((m = t.match(/(?:^|\s)(-?\d{1,3}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/))) return { lat: +m[1], lng: +m[2] };
    if ((m = t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/))) return { lat: +m[1], lng: +m[2] };
    if ((m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/))) return { lat: +m[1], lng: +m[2] };
    if ((m = t.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/))) return { lat: +m[1], lng: +m[2] };
    return null;
  }

  function roadKm(loc, done) {
    var w = wh();
    var url = OSRM + w.lng + ',' + w.lat + ';' + loc.lng + ',' + loc.lat + '?overview=false';
    fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      var d = j && j.routes && j.routes[0] && j.routes[0].distance;
      done(d == null ? null : km(d));
    }).catch(function () { done(null); });
  }

  function siteOf(id) {
    try {
      var w = st().workdays.filter(function (x) { return x.id === id; })[0];
      return w ? (w.site || '') : '';
    } catch (e) { return ''; }
  }

  /* السطر اللي في الإعدادات */
  function settingsLine() {
    var sheet = document.getElementById('sheet');
    if (!sheet || sheet.querySelector('#whLine')) return;
    var body = sheet.querySelector('.sheet-b');
    var head = sheet.querySelector('.sheet-h b');
    if (!body || !head || (head.textContent || '').indexOf('الإعدادات') < 0) return;
    var w = wh();
    var div = document.createElement('div');
    div.id = 'whLine';
    div.className = 'card pad';
    div.style.cssText = 'margin-bottom:12px;padding:12px 14px';
    div.innerHTML = '<div class="row" style="gap:10px;align-items:center;justify-content:space-between">' +
      '<div><div class="t" style="font-weight:800;font-size:13.5px">🏭 المخزن</div>' +
      '<div class="d" style="font-size:12px;color:var(--muted)">' + w.label + ' · ' + w.lat + ', ' + w.lng + '</div></div>' +
      '<a class="btn" style="padding:8px 12px;font-size:12.5px;text-decoration:none" target="_blank" rel="noopener" href="' + maps(w.lat, w.lng) + '">الخريطة</a>' +
      '</div>';
    var first = body.firstChild;
    if (first) body.insertBefore(div, first); else body.appendChild(div);
  }

  /* سطر الموقع + المسافة جوه شيت يوم العمل */
  function workSheetLine() {
    var sheet = document.getElementById('sheet');
    if (!sheet || sheet.querySelector('#f_loc')) return;
    var input = sheet.querySelector('#f_site');
    if (!input) return;
    var wrap = document.createElement('div');
    wrap.id = 'locWrap';
    wrap.innerHTML = '<label class="f"><span>الموقع (اختياري)</span>' +
      '<input id="f_loc" placeholder="الصق لينك جوجل مابس أو 30.9126,30.5759" inputmode="text"></label>' +
      '<div class="xs" id="locDist" style="margin:-4px 2px 10px;font-weight:700"></div>';
    var label = input.closest('label');
    if (label && label.parentNode) label.parentNode.insertBefore(wrap, label.nextSibling);
    else input.parentNode.appendChild(wrap);

    var locIn = sheet.querySelector('#f_loc');
    var out = sheet.querySelector('#locDist');
    var siteNow = function () { var el = sheet.querySelector('#f_site'); return el ? (el.value || '').trim() : ''; };
    var cached = st().siteLocs[siteNow()];
    if (cached) {
      locIn.value = cached.lat + ',' + cached.lng;
      out.textContent = cached.km != null ? 'المسافة من المخزن: ' + fmt(cached.km) : '';
    }
    locIn.addEventListener('change', function () {
      var site = siteNow();
      var loc = parseLoc(locIn.value);
      if (!loc) {
        out.style.color = '#c0392b';
        out.textContent = locIn.value ? 'مش لاقي إحداثيات في النص ده' : '';
        return;
      }
      out.style.color = 'var(--muted)';
      out.textContent = 'بحسب المسافة…';
      var s = st();
      if (site) { s.siteLocs[site] = { lat: loc.lat, lng: loc.lng, km: null }; saveIt(); }
      roadKm(loc, function (k) {
        if (site && k != null) { s.siteLocs[site] = { lat: loc.lat, lng: loc.lng, km: k }; saveIt(); }
        out.style.color = k == null ? '#c0392b' : 'var(--muted)';
        out.textContent = k == null ? 'مش قادر أحسب المسافة دلوقتي' : 'المسافة من المخزن: ' + fmt(k);
        decorate();
      });
    });
  }

  /* المسافة على سطر كل يوم في القايمة */
  function listDistances() {
    var s = st();
    var items = document.querySelectorAll('[data-act="edit-day"]');
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var id = it.getAttribute('data-id');
      var site = siteOf(id);
      if (!site) continue;
      var c = s.siteLocs[site];
      var d = it.querySelector('.d');
      if (!d) continue;
      var old = d.querySelector('.wh-km');
      if (c && c.km != null) {
        if (!old) {
          var sp = document.createElement('span');
          sp.className = 'wh-km';
          sp.style.cssText = 'font-weight:800;color:#2f4a6b';
          sp.textContent = ' · ' + fmt(c.km);
          d.appendChild(sp);
        } else if (old.textContent !== ' · ' + fmt(c.km)) {
          old.textContent = ' · ' + fmt(c.km);
        }
      } else if (old) {
        old.remove();
      }
    }
  }

  var queued = false;
  function decorate() {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      try { wh(); settingsLine(); workSheetLine(); listDistances(); } catch (e) {}
    }, 120);
  }

  function start() {
    decorate();
    try { new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    setInterval(decorate, 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
