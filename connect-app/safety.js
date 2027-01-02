/* السيفتي — متطلبات لكل وظيفة، كل متطلب له تاريخ وتجديد وحالة محسوبة.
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
      { k: 'ddc', t: 'كورس سواقة DDC', months: 24 },
      { k: 'licence', t: 'رخصة القيادة', expiry: true, warn: 30 }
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

  /* ---------- استيراد مرة واحدة من ملفات درايف (سلامة + تاريخ العربيات) ---------- */
  var SEED_STAFF = [
    { k:['حمادة'], name:'', kind:'lead', d:{ medical:'2026-04-11',wah:'2026-04-11',firstaid:'2026-11-14',fire:'2026-11-15',elec:'2026-11-09',risk:'2026-11-10',rdt:'2026-08-22' } },
    { k:['علام'], name:'', kind:'lead', d:{ medical:'2026-11-15',wah:'2025-11-27',firstaid:'2025-11-22',fire:'2025-11-23',elec:'2025-11-24',risk:'2025-11-25',rdt:'2026-02-15' } },
    { k:['زياد'], name:'', kind:'rigger', d:{ medical:'2026-05-25',wah:'2026-06-06',rdt:'2026-12-29' } },
    { k:['عبدالعليم','عبد العليم'], name:'', kind:'rigger', d:{ medical:'2026-08-22',wah:'2025-08-02',rdt:'2026-11-15' } },
    { k:['عبدالدايم','عبد الدايم'], name:'', kind:'rigger', d:{ medical:'2026-10-27',wah:'2026-10-31' } },
    { k:['طه'], name:'', kind:'rigger', d:{ medical:'2026-09-25',wah:'2025-09-30',rdt:'2026-02-15' } },
    { k:['كريم'], name:'', kind:'rigger', d:{ medical:'2026-04-10',wah:'2026-04-11',rdt:'2026-08-22' } },
    { k:['عبدالغني','عبد الغني','عبدالغنى'], name:'', kind:'driver', d:{ medical:'2026-03-25',ddc:'2025-02-23',rdt:'2026-12-29',licence:'2029-05-21' } },
    { k:['عصام'], name:'', kind:'driver', d:{ medical:'2026-08-22',ddc:'2026-08-24',licence:'2032-07-02' } },
  ];
  var SEED_CARS = [
    { k:'9341', odo:54099, papers:[{t:'رخصة العربية',d:'تنتهي 23/01/2029',due:'2029-01-23'},{t:'انتهاء التعاقد',d:'01/01/2028'},{t:'تركيب GPS',d:'26/01/2026'}], mnt:[
      ['2026-02-03','زيت وفلتر',0,1280,'صيانة 1,000 كم — فاتورة 121238'],
      ['2026-04-02','زيت وفلتر',0,10396,'صيانة 10,000 كم — فاتورة 122325'],
      ['2026-06-01','زيت وفلتر',0,20000,'صيانة 20,000 كم (Mansour) — تشيك ليست بدون مبلغ'],
      ['2026-07-29','زيت وفلتر',0,30000,'صيانة 30,000 كم (Mansour)'],
      ['2026-09-29','زيت وفلتر · تيل أمامي · تيل خلفي',0,40000,'صيانة 40,000 كم + تيل أمامي وخلفي (Mansour)'],
      ['2026-12-12','زيت وفلتر',0,50000,'صيانة 50,000 كم — فاتورة 450999 (Mansour)'],
      ['2026-12-20','كاوتش',0,50000,'4 كاوتش Continental 185/65/15 — الأخوه للاستيراد']
    ] },
    { k:'2895', odo:329924, papers:[{t:'رخصة العربية',d:'تنتهي 26/12/2027',due:'2027-12-26'},{t:'انتهاء التعاقد',d:'01/01/2028'}], mnt:[
      ['2023-09-14','كاوتش',0,170879,'4 كاوتش 190/65 R15'],
      ['2024-04-30','زيت وفلتر',0,195000,'صيانة 195,000 كم (Autopower) — فاتورة 50502'],
      ['2024-06-22','زيت وفلتر · تيل أمامي · تيل خلفي',0,205000,'صيانة 205,000 كم + تيل أمامي (Autopower)'],
      ['2024-08-12','زيت وفلتر',0,215000,'صيانة 215,000 كم (Autopower)'],
      ['2024-10-02','زيت وفلتر',0,225000,'صيانة 225,000 كم (Mansour) — فاتورة 450631'],
      ['2024-10-17','كاوتش',0,225000,'4 كاوتش 190/65 R15'],
      ['2024-12-08','زيت وفلتر',0,235000,'صيانة 235,000 كم (Mansour) — فاتورة 450889'],
      ['2025-01-22','زيت وفلتر',0,242000,'فحص شامل 242,000 كم (Mansour) — بدون مبلغ ظاهر'],
      ['2025-03-11','تيل خلفي',0,246000,'تيل خلفي 246,000 كم (Mansour) — فاتورة 450943'],
      ['2025-04-24','زيت وفلتر',0,252000,'صيانة 252,000 كم (Mansour) — فاتورة 450999'],
      ['2025-07-20','زيت وفلتر',0,262000,'صيانة 262,000 كم (Mansour) — فاتورة 482762'],
      ['2025-10-07','زيت وفلتر',0,272000,'صيانة 272,000 كم (Mansour) — فاتورة 488925'],
      ['2025-10-28','كاوتش',0,275000,'4 كاوتش 190/65 R15'],
      ['2025-12-22','زيت وفلتر · تيل أمامي · تيل خلفي',0,282000,'صيانة 282,000 كم + تيل أمامي (Mansour)'],
      ['2026-03-08','زيت وفلتر',0,292000,'صيانة 292,000 كم (Mansour) — فاتورة 450880'],
      ['2026-06-10','زيت وفلتر',0,302584,'صيانة 302,584 كم (تويوتا قباء) — فاتورة 4385'],
      ['2026-08-01','زيت وفلتر',0,310414,'صيانة 310,414 كم (تويوتا قباء) — فاتورة 4438'],
      ['2026-10-15','زيت وفلتر · تيل أمامي · تيل خلفي',0,320000,'صيانة 320,000 كم + تيل أمامي وخلفي (Mansour) — فاتورة 68048'],
      ['2026-11-04','كاوتش',0,325000,'4 كاوتش 190/65 R15'],
      ['2026-12-30','زيت وفلتر · تيل أمامي · تيل خلفي',0,330000,'صيانة 330,000 كم + تيل أمامي وخلفي (Mansour)']
    ] }
  ];
  var SEED_DOCS = {
 "9341": {
  "papers": [
   {
    "t": "رخصة العربية",
    "d": "تنتهي 23/01/2029",
    "link": "https://drive.google.com/file/d/1U52_1vv9p2C_Mwtq9yX2xCy7Oh23SQpI/view"
   },
   {
    "t": "انتهاء التعاقد",
    "d": "01/01/2028",
    "link": "https://drive.google.com/file/d/1EQCyqUcOLL1YLjE-cbLLjDidfd3XPE9n/view"
   },
   {
    "t": "قراءة العداد",
    "d": "54,099 كم · 31/12/2026",
    "link": "https://drive.google.com/file/d/1i6r1BFup69BnlQIuCHSDfIlbyf_h70IT/view"
   }
  ],
  "mnt": {
   "2026-02-03": "https://drive.google.com/file/d/1mgA8cCIvPfDTMhLxxvcSGZagTuKfO8zL/view",
   "2026-04-02": "https://drive.google.com/file/d/1yYAXbZkioxqe_KFqW1YGEDj_qrKDoMaa/view",
   "2026-06-01": "https://drive.google.com/file/d/1iNAGBrkk1etJkXqdzZaBCU3oBnjOXQgP/view",
   "2026-07-29": "https://drive.google.com/file/d/1nu258LzVvm3WiqPv3lRgGyiB5Rh1nauK/view",
   "2026-09-29": "https://drive.google.com/file/d/1D3XZdYZUOAP1VCamgF7ZwvCDRFTQseUT/view",
   "2026-12-12": "https://drive.google.com/file/d/1UqsidEMIZSv_ctK2WLPQZrh5SsEa0qFG/view",
   "2026-12-20": "https://drive.google.com/file/d/1hVFUsPaQYHS5OetdO_M5GNpUveVFMpD-/view"
  }
 },
 "2895": {
  "papers": [
   {
    "t": "رخصة العربية",
    "d": "تنتهي 26/12/2027",
    "link": "https://drive.google.com/file/d/1JEdleRoSc79FI8mpBHdBiipS7J0fy-Qa/view"
   },
   {
    "t": "انتهاء التعاقد",
    "d": "01/01/2028",
    "link": "https://drive.google.com/file/d/1IXWvwMvkRD9SI7Lo2ME2BkQcHMM8ICge/view"
   },
   {
    "t": "قراءة العداد",
    "d": "329,924 كم · 31/12/2026",
    "link": "https://drive.google.com/file/d/1PXwv1pXx53EeAoTKKhIuwrFz2s9dVnju/view"
   }
  ],
  "mnt": {
   "2024-04-30": "https://drive.google.com/file/d/1mTvt1E_P7K3QS1TadHv3Ggrth1btuTqr/view",
   "2024-06-22": "https://drive.google.com/file/d/1dwWhdu2AJrYJH6pvyaSopeRWembnGJOM/view",
   "2024-08-12": "https://drive.google.com/file/d/1peZD-IOH4jL_8C6seiEv09M8jjKYzKBq/view",
   "2024-10-02": "https://drive.google.com/file/d/10z7D9nqAobnlBBFrpvQFztaFJPslSBNz/view",
   "2024-12-08": "https://drive.google.com/file/d/1cIS2YgrWJl4lHX0cwDCBL_0FjkpnlOg3/view",
   "2025-01-22": "https://drive.google.com/file/d/1z9PdKCCJJ1RQFg9RfVj99YFAlOMkKWD_/view",
   "2025-03-11": "https://drive.google.com/file/d/1LDI6lH1Z2b6vWHSl8X5QSTCzYimfIz7q/view",
   "2025-04-24": "https://drive.google.com/file/d/1Bts5cd9P9Ltq5SE8LBdCjOH-vrWw-0Az/view",
   "2025-07-20": "https://drive.google.com/file/d/1mjqSSErJ7GQA5xZ2pWhpUpuzRY-OmtBi/view",
   "2025-10-07": "https://drive.google.com/file/d/1AgjUwqWAcpaudAfhbrCs5bV1vxL6MxME/view",
   "2025-12-22": "https://drive.google.com/file/d/1pdidSXrpHLsHj4JH4GW695d2icLKCp1t/view",
   "2026-03-08": "https://drive.google.com/file/d/1iM_thlgW7Znf_XVNukE4RHGtWp0EyBNO/view",
   "2026-06-10": "https://drive.google.com/file/d/11Ido6YEir0Je6brb49KSLdhSuvbgggYH/view",
   "2026-08-01": "https://drive.google.com/file/d/1N-XRhWJJRvSg8SfexNB6DQ24NS-DQCv0/view",
   "2026-10-15": "https://drive.google.com/file/d/1euzlJNtig-tts4cGYIvr7Mvxd1PkboXi/view",
   "2026-12-30": "https://drive.google.com/file/d/1-vdSZXJFkKMLMPNELnzEDrEVWzDfleMv/view",
   "2023-09-14": "https://drive.google.com/file/d/12UOgz4LnCpiUFBq2sKNIIpiIlQLuMgD6/view",
   "2024-10-17": "https://drive.google.com/file/d/19s75b8eqtcSSWerbDP20FGuEe0AuThXD/view",
   "2025-10-28": "https://drive.google.com/file/d/1mkqvK-U8CDRBlV0RULFk4EQCm1QO7Hbi/view",
   "2026-11-04": "https://drive.google.com/file/d/1qIszs69EUFUzEg-wj0FtWpyHKnqBcMii/view"
  }
 }
}

  /* the folder that holds every certificate file: a requirement with no file
     of its own opens this instead of being a dead chip */
  var FOLDER = 'https://drive.google.com/drive/folders/10Crj2C1m0ZIwQvhd2gvG-e438f1ZJwYK';
  var LINKS = {
 "حمادة": {
  "medical": "https://drive.google.com/file/d/1i248m_ZIOORge5EVO1pCHVmGYljqqB9F/view",
  "wah": "https://drive.google.com/file/d/11rk7JpViVgCNv6t4YuBGZ26zhSLN0QAs/view",
  "firstaid": "https://drive.google.com/file/d/1wOUkzhfIeuksRtyj7oUBw2b8fxCZdn4a/view",
  "fire": "https://drive.google.com/file/d/1PsupolkILCXC7IQJDEi47vaI96Z1AH7I/view",
  "elec": "https://drive.google.com/file/d/11nWcomIfdwQjShCHHUCrPFDf6W1vCyR5/view",
  "risk": "https://drive.google.com/file/d/1nN_6QGsbYn2C8h6AbDQS49IT2tRlrn1f/view",
  "rdt": "https://drive.google.com/file/d/1TMcl6PiL3Gu0q4Pp8MZwixsXVawellKg/view"
 },
 "علام": {
  "medical": "https://drive.google.com/file/d/1F7oqxl4EVN6qQyBjeq5PXr-qJAcpwG35/view",
  "wah": "https://drive.google.com/file/d/1PD1PqW4U13pohhfcvzGPgrKZc0WXCp4O/view",
  "firstaid": "https://drive.google.com/file/d/12cIx4o7iGu6eM0fWGZ63zI5h6kYHCRya/view",
  "fire": "https://drive.google.com/file/d/1uxz7I86lDo67ZqYOUpT3Bl-YXPsMjY-s/view",
  "elec": "https://drive.google.com/file/d/1BdncegDkuav0So0-uarh5vlfxkfzdDbT/view",
  "risk": "https://drive.google.com/file/d/1rVmKjyg_rz7LmrTM-xYCwL6BcWR8LaCX/view",
  "rdt": "https://drive.google.com/file/d/1DYvSLINGNW1d-5FGYR4L06lMvzNrHVBe/view"
 },
 "زياد": {
  "medical": "https://drive.google.com/file/d/197J4J6ppdJu4DUJChwT2SddgdKJIwDGn/view",
  "wah": "https://drive.google.com/file/d/1Vf2_5-I-jiUXagpDN4lJ8kB4Aw13QSeN/view",
  "rdt": "https://drive.google.com/file/d/1sdbIunEoc1Ei2cN1qUuhtSYDiNPMRBQ3/view"
 },
 "عبدالعليم": {
  "medical": "https://drive.google.com/file/d/1Gi4nQNH1grYGwd60JzHLtwdTZ2uuFLda/view",
  "wah": "https://drive.google.com/file/d/1SvNyMaNNscAtajbjFpevGgkN-6y0KuO5/view",
  "rdt": "https://drive.google.com/file/d/13ANzyhlbWk2v2cMqNIT1fFysgBoHb-Rh/view"
 },
 "عبدالدايم": {
  "medical": "https://drive.google.com/file/d/1QtYzhEhooDOS27ZNUp5OyescnpdweFY8/view",
  "wah": "https://drive.google.com/file/d/1j9NA90LLqmRHRGAsZ_uHS9iNMoGo2_Qd/view"
 },
 "طه": {
  "medical": "https://drive.google.com/file/d/1cNlHOcYJPXHZtjQca4Pqm20jSMx5KOJz/view",
  "wah": "https://drive.google.com/file/d/1JGrYAALNHbhbHGtu2PsgA7v90vvOPBHn/view",
  "rdt": "https://drive.google.com/file/d/1BRMvlL71VYRKiwKG9KB4QLmEEHvuITeC/view"
 },
 "كريم": {
  "medical": "https://drive.google.com/file/d/1T5qKF81oaFTxqJ7VMuhLG5IrPYfgMVII/view",
  "wah": "https://drive.google.com/file/d/1G8O1b9bKKUqPw5k2D8h0ROCwJLhyqsqV/view",
  "rdt": "https://drive.google.com/file/d/1ssmfjczv_McfRRIzfg5bvx2ec-FyJM75/view"
 },
 "عبدالغني": {
  "medical": "https://drive.google.com/file/d/17EI89hdO24eHkuIkeNMsfiR8Gwui_vgD/view",
  "ddc": "https://drive.google.com/file/d/1mCYN5i6ZfAeoa_CP3S8RXz7BUTs7zJrq/view",
  "rdt": "https://drive.google.com/file/d/1GpJsRuX3XuhauCZldBwuPvjt_3htIWug/view",
  "licence": "https://drive.google.com/file/d/1NfEYCT6DqbswG7FlM3GNBl7dAUtTLnbc/view"
 },
 "عصام": {
  "medical": "https://drive.google.com/file/d/1J5DfAF_Z0_4-9OR7j1nk580YaE2hf6q-/view",
  "ddc": "https://drive.google.com/file/d/1RrA871qTYtHFQR52sIzWKgXfqaT6EImX/view",
  "licence": "https://drive.google.com/file/d/1PyNZgsZ2Fzllrwlj5fQcyrRbotClMEdz/view"
 }
};
  /* ---------- بلانة ٢ يناير ٢٠٢٧ (اتسجلت مرة واحدة) ---------- */
  var PLAN = {
    date: '2027-01-02',
    action: 'Rollout ER',
    teams: [
      { t: 1, site: 'D5089', k: [['عبدالعليم','عبد العليم'],['زياد'],['طه'],['عبدالدايم','عبد الدايم','عبدالديم'],['عصام']] },
      { t: 2, site: 'D6361', k: [['علام'],['حمادة','حماده'],['كريم'],['عبدالغني','عبد الغني','عبدالغنى']] }
    ]
  };
  function applyPlan(){
    var b = bridge(); if (!b || !b.addWorkdays) return;
    try { if (b.planDone && b.planDone()) { if (b.fixPlanAction) b.fixPlanAction(PLAN.date, PLAN.action); if (b.fixPlanSite) { b.fixPlanSite(PLAN.date,'D5089 RO','D5089'); b.fixPlanSite(PLAN.date,'D6361 RO','D6361'); } return; } } catch (e) {}
    var list = [];
    PLAN.teams.forEach(function (tm) {
      tm.k.forEach(function (keys) {
        var s2 = findStaff(b, keys);
        if (s2) list.push({ date: PLAN.date, staffId: s2.id, site: tm.site, team: tm.t, kind: 'work', action: PLAN.action });
      });
    });
    if (list.length === 9) { b.addWorkdays(list); if (b.markPlan) b.markPlan(); }
  }
  function norm(s){return String(s||'').replace(/[\s\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')}
  function findStaff(b,keys){
    var list=b.staff?b.staff():[];
    for(var i=0;i<list.length;i++){
      var n=norm(list[i].name);
      for(var j=0;j<keys.length;j++){ if(keys[j]&&n.indexOf(norm(keys[j]))>=0) return list[i]; }
    }
    return null;
  }
  function seedOnce(){
    var b=bridge(); if(!b||!b.seedDone) return;
    try{ if(b.seedDone()) return; }catch(e){ return; }
    var cur=data(), changed=false;
    SEED_STAFF.forEach(function(sp){
      var s=findStaff(b,sp.k);
      var id=s?s.id:('sfx_'+norm(sp.k[0]).replace(/[^\u0600-\u06FFa-z0-9]/g,''));
      var rec=cur[id]||{links:{}};
      rec.kind=sp.kind;
      if(!s&&sp.name) rec.name=sp.name;
      for(var k in sp.d){ if(!rec[k]){ rec[k]=sp.d[k]; changed=true; } }
      cur[id]=rec;
    });
    if(changed) save(cur);
    var FOLDER='https://drive.google.com/drive/folders/10Crj2C1m0ZIwQvhd2gvG-e438f1ZJwYK';
    SEED_STAFF.forEach(function(sp){
      var s2=findStaff(b,sp.k);
      var id2=s2?s2.id:('sfx_'+norm(sp.k[0]).replace(/[^\u0600-\u06FFa-z0-9]/g,''));
      var rec2=cur[id2]; if(!rec2) return;
      rec2.links=rec2.links||{};
      for(var k2 in sp.d){ if(!rec2.links[k2]) rec2.links[k2]=FOLDER; }
      cur[id2]=rec2;
    });
    save(cur);
    if(b.cars&&b.addMaint){
      var cs=b.cars()||[];
      SEED_CARS.forEach(function(sc){
        var car=null;
        for(var i=0;i<cs.length;i++){ if(String(cs[i].plate||'').replace(/\s/g,'').indexOf(sc.k)>=0){ car=cs[i]; break; } }
        if(!car) return;
        var list=sc.mnt.map(function(r){ return {carId:car.id,date:r[0],type:r[1],types:r[1].split(' · '),km:r[3],cost:r[2],note:r[4]}; });
        b.addMaint(list);
        if(sc.odo) b.setOdo(car.id,sc.odo);
        if(b.setPapers&&sc.papers) b.setPapers(car.id,sc.papers);
      });
    }
    b.markSeed();
  }
  function dropRemoved(){
    var b=bridge(); if(!b) return;
    var cur=data(), changed=false;
    Object.keys(cur).forEach(function(id){
      var r=cur[id]||{};
      if(/^sfx_/.test(id)||/أحمد عادل|احمد عادل/.test(r.name||'')){ delete cur[id]; changed=true; }
    });
    if(changed) save(cur);
  }
  function migrateLinks(){
    var b=bridge(); if(!b) return;
    var cur=data(), changed=false;
    Object.keys(LINKS).forEach(function(key){
      var s2=findStaff(b,[key]);
      var id=s2?s2.id:('sfx_'+norm(key).replace(/[^\u0600-\u06FFa-z0-9]/g,''));
      var rec=cur[id]; if(!rec) return;
      rec.links=rec.links||{};
      var m=LINKS[key];
      for(var k in m){ if(rec.links[k]!==m[k]){ rec.links[k]=m[k]; changed=true; } }
      cur[id]=rec;
    });
    SEED_STAFF.forEach(function(sp){
      if(!sp.d||!sp.d.licence) return;
      var s4=findStaff(b,sp.k);
      var id4=s4?s4.id:('sfx_'+norm(sp.k[0]).replace(/[^\u0600-\u06FFa-z0-9]/g,''));
      var r4=cur[id4]; if(!r4) return;
      if(!r4.licence){ r4.licence=sp.d.licence; changed=true; }
      if(r4.licence==='2029-07-03'&&sp.d.licence==='2032-07-02'){ r4.licence='2032-07-02'; changed=true; }
      if(r4.flags&&r4.flags.licence){ delete r4.flags.licence; changed=true; }
      cur[id4]=r4;
    });
    if(changed) save(cur);
  }
  function migrateDocs(){
    var b=bridge(); if(!b||!b.setPapers) return;
    var cs=b.cars()||[];
    Object.keys(SEED_DOCS).forEach(function(k){
      var car=null;
      for(var i=0;i<cs.length;i++){ if(String(cs[i].plate||'').replace(/\s/g,'').indexOf(k)>=0){ car=cs[i]; break; } }
      if(!car) return;
      var d=SEED_DOCS[k];
      b.setPapers(car.id,d.papers);
      if(b.linkMaint) b.linkMaint(car.id,d.mnt);
      if(b.zeroMaint) b.zeroMaint();
    });
  }
  [5000,12000,25000].forEach(function(ms){ setTimeout(function(){ try{ dropRemoved(); seedOnce(); migrateLinks(); migrateDocs(); applyPlan(); }catch(e){} }, ms); });


  function kindOf(role) {
    role = role || '';
    if (/تيم ليدر|قائد فريق|team ?lead/i.test(role)) return 'lead';
    if (/سواق|driver/i.test(role)) return 'driver';
    if (/ريجر|فني|technician|rigger/i.test(role)) return 'rigger'; /* الفني هو الريجر */
    return null;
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
    if (req.expiry) {
      if (v == null) return { level: 'bad', text: 'ناقص', days: -9999 };
      var dd2 = Math.round((v - now) / 864e5);
      if (now > v) return { level: 'bad', text: LABEL.bad, days: dd2 };
      if (now > v - (req.warn || SOON_DAYS) * 864e5) return { level: 'warn', text: LABEL.warn, days: dd2 };
      return { level: 'ok', text: LABEL.ok, days: dd2 };
    }
    if (v == null) return { level: 'bad', text: 'ناقص', days: -9999 };
    var end = addMonths(rec[req.k], req.months);
    var days = Math.round((end - now) / 864e5);
    if (now > end) return { level: 'bad', text: LABEL.bad, days: days };
    if (now > end - SOON_DAYS * 864e5) return { level: 'warn', text: LABEL.warn, days: days };
    return { level: 'ok', text: LABEL.ok, days: days };
  }
  function personStatus(p, rec) {
    var kind = (rec && rec.kind) || kindOf(p.role); if (!kind) return null;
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
    var d = data(), out = [], seen = {};
    staff().forEach(function (p) {
      var st = personStatus(p, d[p.id] || {});
      if (st) { out.push({ p: p, st: st }); seen[p.id] = 1; }
    });
    Object.keys(d).forEach(function (id) {
      if (seen[id]) return;
      var rec = d[id] || {};
      if (!rec.name) return;
      var st = personStatus({ id: id, name: rec.name, role: '' }, rec);
      if (st) out.push({ p: { id: id, name: rec.name, role: '' }, st: st });
    });
    return out;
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
      '<div style="font-weight:800;font-size:14px">🦺 السيفتي <span style="font-weight:700;font-size:12px;color:' + (due.length ? '#c0392b' : '#1e7b4d') + '">' + head + '</span></div>' +
      '<button class="btn" data-sf="open" style="padding:7px 12px;font-size:12.5px">افتح</button></div>' +
      (rows || '<div class="xs muted" style="margin-top:6px">مفيش تجديدات مطلوبة دلوقتي.</div>');
    btnrow.parentNode.insertBefore(el, btnrow.nextSibling);
  }

  function panel() {
    var old = document.getElementById('sfPanel'); if (old) old.remove();
    var list = people(), d0 = data();
    var body = list.map(function (x) {
      var lk = (d0[x.p.id] || {}).links || {};
      var chips = x.st.rows.map(function (r) {
        /* a requirement with no certificate file opens the Drive folder that holds
           them, so no chip is a dead end */
        var href = lk[r.req.k] || FOLDER;
        var c = chip(r.st.level, r.req.t + ': ' + r.st.text + (href ? ' 🔗' : ''));
        if (!href) return c;
        return '<a href="' + String(href).replace(/"/g, '%22') + '" target="_blank" rel="noopener" style="text-decoration:none;display:inline-block">' + c + '</a>';
      }).join('');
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
      '<b style="font-size:15px">السيفتي</b><button class="btn" data-sf="close" style="padding:6px 12px;font-size:12.5px">إغلاق</button></div>' +
      '<div class="xs muted" style="margin-bottom:6px;font-size:11.5px">ميديكال سنة · RDT بعد ٦ شهور من الميديكال · كل الكورسات سنتين</div>' +
      (body || '<div class="xs muted">مفيش حد متسجل ريجر أو تيم ليدر.</div>') + '</div>';
    document.body.appendChild(wrap);
  }

  function editSheet(id) {
    var d = data(), rec = d[id] || {};
    var p = staff().filter(function (x) { return x.id === id; })[0] || { id: id, name: rec.name || '' };
    var kind = rec.kind || kindOf(p.role);
    if (!kind) return;
    var fields = REQS[kind].map(function (req) {
      return '<label class="f"><span>' + req.t + (req.from ? ' (لو الميديكال عدى ٦ شهور)' : '') + (req.expiry ? ' (تاريخ الانتهاء)' : '') + '</span>' +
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
    var id = wrap._id, kind = wrap._kind, d = data(), prev = d[id] || {}, rec = { links: prev.links || {} };
    if (prev.kind) rec.kind = prev.kind;
    if (prev.name) rec.name = prev.name;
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
