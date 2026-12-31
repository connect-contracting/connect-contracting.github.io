/* السلامة — متطلبات لكل وظيفة، كل متطلب له تاريخ وتجديد وحالة محسوبة.
   البيانات في حالة التطبيق نفسها (S.safety) عن طريق جسر في index.html،
   فبتتزامن مع الحساب. كارت صغير على الرئيسية + لوحة واحدة، مفيش شاشات زيادة.
   ريجر: ميديكال + WAH + RDT. تيم ليدر: نفس التلاتة + إسعافات أولية + حريق + كهرباء + ريسك. سواق: ميديكال + RDT + DDC كل سنتين. */

(function () {
  'use strict';
  var SOON_DAYS = 7;
  var REQS = {
    rigger: [
      { k: 'medical', t: 'ميديكال', months: 12 },
      { k: 'wah', t: 'كورس WAH', months: 24 },
      { k: 'rdt', t: 'تحليل RDT', from: 'medical', after: 6 }
    ],
    driver: [
      { k: 'medical', t: 'ميديكال', months: 12 },
      { k: 'rdt', t: 'تحليل RDT', from: 'medical', after: 6 },
      { k: 'ddc', t: 'كورس سواقة DDC', months: 24 }
    ],
    lead: [
      { k: 'medical', t: 'ميديكال', months: 12 },
      { k: 'wah', t: 'كورس WAH', months: 24 },
      { k: 'rdt', t: 'تحليل RDT', from: 'medical', after: 6 },
      { k: 'firstaid', t: 'إسعافات أولية', months: 24 },
      { k: 'fire', t: 'حريق', months: 24 },
      { k: 'elec', t: 'كهرباء', months: 24 },
      { k: 'risk', t: 'ريسك', months: 24 }
    ]
  };
  var LABEL = { ok: 'ساري', warn: 'قرب يخلص', bad: 'منتهي' };
  var KINDNAME = { rigger: 'ريجر', lead: 'تيم ليدر', driver: 'سواق' };

  function bridge() { return window.__CT_BRIDGE || null; }
  function staff() { var b = bridge(); return b ? b.staff() : []; }
  function data() { var b = bridge(); return (b && b.safety()) || {}; }
  function save(next) { var b = bridge(); if (b) b.setSafety(next); }

  function kindOf(role) {
    role = role || '';
    if (/تيم ليدر|قائد فريق|team ?lead/i.test(role)) return 'lead';
    if (/سواق|driver/i.test(role)) return 'driver';
    return 'rigger'; /* الفني هو الريجر، وكل حد في الفريق بيتحسب تحت التلاتة */
  }
  function parse(iso) { var t = Date.parse(iso || ''); return isFinite(t) ? t : null; }
  function addMonths(iso, m) { var t = parse(iso); if (t == null) return null; var d = new Date(t); d.setMonth(d.getMonth() + m); return d.getTime(); }
  function toIso(v) {
    var m = String(v || '').trim().match(/^(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{2,4})$/);
    if (!m) return null;
    var d = +m[1], mo = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function fmt(iso) { var t = parse(iso); if (t == null) return '—'; var d = new Date(t); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); }

  /* حالة متطلب واحد */
  function reqStatus(req, rec) {
    rec = rec || {};
    var now = Date.now(), v = parse(rec[req.k]);
    if (req.from) {
      var base = parse(rec[req.from]);
      if (base == null) return { level: 'bad', text: 'مستني الميديكال' };
      var due = addMonths(rec[req.from], req.after);
      var dd = Math.round((due - now) / 864e5);
      if (v != null && v >= due) return { level: 'ok', text: LABEL.ok, days: 9999 };
      if (now >= due) return { level: 'bad', text: 'مطلوب دلوقتي', days: dd };
      if (now >= due - SOON_DAYS * 864e5) return { level: 'warn', text: 'قريب', days: dd };
      return { level: 'ok', text: 'مش مطلوب', days: dd };
    }
    if (v == null) return { level: 'bad', text: 'ناقص', days: -9999 };
    var end = addMonths(rec[req.k], req.months);
    var days = Math.round((end - now) / 864e5);
    if (now > end) return { level: 'bad', text: LABEL.bad, days: days };
    if (now > end - SOON_DAYS * 864e5) return { level: 'warn', text: LABEL.warn, days: days };
    return { level: 'ok', text: LABEL.ok, days: days };
  }
  function personStatus(p, rec) {
    var kind = kindOf(p.role); if (!kind) return null;
    var out = { kind: kind, rows: [], bad: 0, warn: 0, soonest: 9999 };
    REQS[kind].forEach(function (req) {
      var st = reqStatus(req, rec);
      out.rows.push({ req: req, st: st, date: (rec || {})[req.k] || '' });
      if (st.level === 'bad') out.bad++;
      else if (st.level === 'warn') out.warn++;
      if (st.level !== 'ok' && typeof st.days === 'number' && st.days < out.soonest) out.soonest = st.days;
    });
    out.level = out.bad ? 'bad' : out.warn ? 'warn' : 'ok';
    return out;
  }
  function people() {
    var d = data();
    return staff().map(function (p) { return { p: p, st: personStatus(p, d[p.id] || {}) }; })
      .filter(function (x) { return x.st; });
  }

  function chip(level, text) {
    var bg = level === 'bad' ? '#fdecea' : level === 'warn' ? '#fff4e0' : '#e8f5ee';
    var fg = level === 'bad' ? '#c0392b' : level === 'warn' ? '#a8650f' : '#1e7b4d';
    return '<span style="display:inline-block;background:' + bg + ';color:' + fg + ';font-weight:800;font-size:11px;padding:2px 7px;border-radius:999px;margin:2px 4px 2px 0">' + text + '</span>';
  }

  function card() {
    if (document.getElementById('sfCard')) return;
    var btnrow = [].slice.call(document.querySelectorAll('.btnrow')).filter(function (b) { return /\+ بلانة/.test(b.textContent || ''); })[0];
    if (!btnrow) return;
    var list = people(), due = list.filter(function (x) { return x.st.level !== 'ok'; })
      .sort(function (a, b) { return a.st.soonest - b.st.soonest; });
    var head = due.length ? (due.length + ' محتاجين متابعة') : 'كله سليم';
    var rows = due.slice(0, 3).map(function (x) {
      var names = x.st.rows.filter(function (r) { return r.st.level !== 'ok'; }).map(function (r) { return r.req.t; });
      return '<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid rgba(0,0,0,.06)">' +
        '<span style="font-weight:800;font-size:13px">' + (x.p.name || '') + '</span>' +
        '<span style="font-size:12px;color:#8a6d3b">' + names.join(' · ') + '</span></div>';
    }).join('');
    var el = document.createElement('div');
    el.id = 'sfCard';
    el.className = 'card';
    el.style.cssText = 'margin-top:12px;padding:12px 14px';
    el.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px">' +
      '<div style="font-weight:800;font-size:14px">🦺 السلامة <span style="font-weight:700;font-size:12px;color:' + (due.length ? '#c0392b' : '#1e7b4d') + '">' + head + '</span></div>' +
      '<button class="btn" data-sf="open" style="padding:7px 12px;font-size:12.5px">افتح</button></div>' +
      (rows || '<div class="xs muted" style="margin-top:6px">مفيش تجديدات مطلوبة دلوقتي.</div>');
    btnrow.parentNode.insertBefore(el, btnrow.nextSibling);
  }

  function panel() {
    var old = document.getElementById('sfPanel'); if (old) old.remove();
    var list = people();
    var body = list.map(function (x) {
      var chips = x.st.rows.map(function (r) { return chip(r.st.level, r.req.t + ': ' + r.st.text); }).join('');
      return '<div style="padding:10px 0;border-top:1px solid rgba(0,0,0,.07)">' +
        '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center">' +
        '<span style="font-weight:800;font-size:13.5px">' + (x.p.name || '') + ' <span class="xs muted" style="font-weight:600;font-size:11px">' + (KINDNAME[x.st.kind] || x.p.role || '') + '</span></span>' +
        '<button class="btn" data-sf-edit="' + x.p.id + '" style="padding:5px 10px;font-size:12px">تعديل</button></div>' +
        '<div style="margin-top:4px">' + chips + '</div></div>';
    }).join('');
    var wrap = document.createElement('div');
    wrap.id = 'sfPanel';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.35);display:flex;align-items:flex-end';
    wrap.innerHTML = '<div style="background:#fff;width:100%;max-height:85vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px 16px 22px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
      '<b style="font-size:15px">السلامة</b><button class="btn" data-sf="close" style="padding:6px 12px;font-size:12.5px">إغلاق</button></div>' +
      '<div class="xs muted" style="margin-bottom:6px;font-size:11.5px">ميديكال سنة · RDT بعد ٦ شهور من الميديكال · كل الكورسات سنتين</div>' +
      (body || '<div class="xs muted">مفيش حد متسجل ريجر أو تيم ليدر.</div>') + '</div>';
    document.body.appendChild(wrap);
  }

  function editSheet(id) {
    var d = data(), rec = d[id] || {};
    var p = staff().filter(function (x) { return x.id === id; })[0] || {};
    var kind = kindOf(p.role);
    if (!kind) return;
    var fields = REQS[kind].map(function (req) {
      return '<label class="f"><span>' + req.t + (req.from ? ' (لو الميديكال عدى ٦ شهور)' : '') + '</span>' +
        '<input type="text" inputmode="numeric" autocomplete="off" dir="ltr" id="sf_' + req.k + '" placeholder="31/12/2026" value="' + (rec[req.k] ? fmt(rec[req.k]) : '') + '" style="direction:ltr;text-align:center;font-weight:700;letter-spacing:.5px"></label>' +
        '<label class="f"><span>لينك شهادة ' + req.t + '</span>' +
        '<input id="sfL_' + req.k + '" dir="ltr" style="direction:ltr;text-align:left" value="' + (((rec.links || {})[req.k]) || '') + '" placeholder="https://drive.google.com/..."></label>';
    }).join('');
    var wrap = document.createElement('div');
    wrap.id = 'sfEdit';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.45);display:flex;align-items:flex-end';
    wrap.innerHTML = '<div style="background:#fff;width:100%;max-height:90vh;overflow:auto;border-radius:18px 18px 0 0;padding:16px 16px 22px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:15px">' + (p.name || '') + '</b>' +
      '<button class="btn" data-sf="close2" style="padding:6px 12px;font-size:12.5px">إغلاق</button></div>' +
      fields + '<button class="btn primary" data-sf="save" style="width:100%;margin-top:10px">حفظ</button></div>';
    wrap._id = id; wrap._kind = kind;
    document.body.appendChild(wrap);
  }

  function collectSave() {
    var wrap = document.getElementById('sfEdit'); if (!wrap) return;
    var id = wrap._id, kind = wrap._kind, d = data(), rec = { links: {} };
    REQS[kind].forEach(function (req) {
      var dv = (document.getElementById('sf_' + req.k) || {}).value || '';
      var lv = ((document.getElementById('sfL_' + req.k) || {}).value || '').trim();
      var iso = toIso(dv); if (iso) rec[req.k] = iso;
      if (lv) rec.links[req.k] = lv;
    });
    d[id] = rec;
    save(d);
    wrap.remove();
    var c = document.getElementById('sfCard'); if (c) c.remove();
    panel();
    setTimeout(card, 60);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-sf],[data-sf-edit]') : null;
    if (!t) return;
    var act = t.getAttribute('data-sf'), edit = t.getAttribute('data-sf-edit');
    if (edit) { editSheet(edit); return; }
    if (act === 'open') panel();
    else if (act === 'close') { var p = document.getElementById('sfPanel'); if (p) p.remove(); }
    else if (act === 'close2') { var q = document.getElementById('sfEdit'); if (q) q.remove(); }
    else if (act === 'save') collectSave();
  }, true);

  var queued = false;
  function tick() { if (queued) return; queued = true; setTimeout(function () { queued = false; try { card(); } catch (e) {} }, 200); }
  function start() { tick(); try { new MutationObserver(tick).observe(document.body, { childList: true, subtree: true }); } catch (e) {} setInterval(tick, 2500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
