/* المخزن ومسافة الطريق — سطر واحد في الإعدادات، وسطر واحد على السايت.
   المخزن محفوظ مرة واحدة هنا، ولكل سايت موقع اختياري (لينك مابس أو إحداثيات).
   المسافة مسافة طريق من OSRM (OpenStreetMap) — مش خط مستقيم.
   لو السايت ملوش موقع، مفيش رقم ومفيش تخمين. */
(function () {
  'use strict';
  var WH = { lat: 30.912605, lng: 30.575929, label: 'محطة صفط الملوك، البحيرة' };
  var OSRM = 'https://router.project-osrm.org/route/v1/driving/';
  var KEY = 'ct_wh_v1';

  function store() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function put(obj) { try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) {} }
  function locs() { var s = store(); if (!s.locs) { s.locs = {}; put(s); } return s.locs; }
  function saveLoc(site, rec) { var s = store(); if (!s.locs) s.locs = {}; s.locs[site] = rec; put(s); }

  function maps(lat, lng) { return 'https://maps.google.com/?q=' + lat + ',' + lng; }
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
    var url = OSRM + WH.lng + ',' + WH.lat + ';' + loc.lng + ',' + loc.lat + '?overview=false';
    fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      var d = j && j.routes && j.routes[0] && j.routes[0].distance;
      done(d == null ? null : d / 1000);
    }).catch(function () { done(null); });
  }

  /* سطر المخزن في الإعدادات */
  function settingsLine() {
    var sheet = document.getElementById('sheet');
    if (!sheet || sheet.querySelector('#whLine')) return;
    var body = sheet.querySelector('.sheet-b');
    var head = sheet.querySelector('.sheet-h b');
    if (!body || !head || (head.textContent || '').indexOf('الإعدادات') < 0) return;
    var div = document.createElement('div');
    div.id = 'whLine';
    div.className = 'card pad';
    div.style.cssText = 'margin-bottom:12px;padding:12px 14px';
    div.innerHTML = '<div class="row" style="gap:10px;align-items:center;justify-content:space-between">' +
      '<div><div class="t" style="font-weight:800;font-size:13.5px">\uD83C\uDFED المخزن</div>' +
      '<div class="d" style="font-size:12px;color:var(--muted)">' + WH.label + ' \u00B7 <span dir="ltr">' + WH.lat + ', ' + WH.lng + '</span></div></div>' +
      '<a class="btn" style="padding:8px 12px;font-size:12.5px;text-decoration:none" target="_blank" rel="noopener" href="' + maps(WH.lat, WH.lng) + '">الخريطة</a>' +
      '</div>';
    body.insertBefore(div, body.firstChild || null);
  }

  /* حقل الموقع + المسافة جوه شيت يوم العمل */
  function workSheetLine() {
    var sheet = document.getElementById('sheet');
    if (!sheet || sheet.querySelector('#f_loc')) return;
    var input = sheet.querySelector('#f_site');
    if (!input) return;
    var wrap = document.createElement('div');
    wrap.id = 'locWrap';
    wrap.innerHTML = '<label class="f"><span>الموقع (اختياري)</span>' +
      '<input id="f_loc" dir="ltr" style="direction:ltr;text-align:left" placeholder="الصق لينك جوجل مابس أو 30.9126,30.5759"></label>' +
      '<div class="xs" id="locDist" style="margin:-4px 2px 10px;font-weight:700"></div>';
    var label = input.closest('label');
    if (label && label.parentNode) label.parentNode.insertBefore(wrap, label.nextSibling);
    else input.parentNode.appendChild(wrap);

    var locIn = sheet.querySelector('#f_loc');
    var out = sheet.querySelector('#locDist');
    var siteNow = function () { var el = sheet.querySelector('#f_site'); return el ? (el.value || '').trim() : ''; };
    var known = locs()[siteNow()];
    if (known) {
      locIn.value = known.lat + ',' + known.lng;
      if (known.km != null) out.textContent = 'المسافة من المخزن: ' + fmt(known.km);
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
      if (site) saveLoc(site, { lat: loc.lat, lng: loc.lng, km: null });
      roadKm(loc, function (k) {
        if (site && k != null) saveLoc(site, { lat: loc.lat, lng: loc.lng, km: k });
        out.style.color = k == null ? '#c0392b' : 'var(--muted)';
        out.textContent = k == null ? 'مش قادر أحسب المسافة دلوقتي' : 'المسافة من المخزن: ' + fmt(k);
        decorate();
      });
    });
  }

  /* المسافة على سطر كل يوم في القايمة */
  function listDistances() {
    var map = locs();
    var items = document.querySelectorAll('[data-act="edit-day"]');
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var d = it.querySelector('.d');
      if (!d) continue;
      var txt = (d.textContent || '').replace(/\s*·\s*[\d.]+ كم\s*$/, '');
      var parts = txt.split(' · ');
      var site = (parts[parts.length - 1] || '').trim();
      var rec = site ? map[site] : null;
      var old = d.querySelector('.wh-km');
      if (rec && rec.km != null) {
        var val = ' · ' + fmt(rec.km);
        if (!old) {
          var sp = document.createElement('span');
          sp.className = 'wh-km';
          sp.style.cssText = 'font-weight:800;color:#2f4a6b';
          sp.textContent = val;
          d.appendChild(sp);
        } else if (old.textContent !== val) { old.textContent = val; }
      } else if (old) { old.remove(); }
    }
  }

  var queued = false;
  function decorate() {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      try { settingsLine(); workSheetLine(); listDistances(); } catch (e) {}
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
