/* Connect One - accounts and sync (Firebase Auth + Firestore).
   The data key still comes only from the data password (see vault.js); this file
   only moves ciphertext. Every record is encrypted on the device before it is
   written, so the server holds ids, stamps and ciphertext - nothing readable.

   Firestore layout
     acc/{uid}            { salt, createdAt }        one per account, salt is public
     acc/{uid}/r/{docId}  { col, u, ct }             one doc per record, ct encrypted
     acc/{uid}/dev/{id}   { name, ua, seen }         the device list
*/
(function(root){
'use strict';

var CFG={
  apiKey:"AIzaSyAkTypwY8HAzafxHAVjl6xXS8Ovg97z0rw",
  authDomain:"connect-one-b0e4b.firebaseapp.com",
  projectId:"connect-one-b0e4b",
  storageBucket:"connect-one-b0e4b.firebasestorage.app",
  messagingSenderId:"477448788605",
  appId:"1:477448788605:web:028a78b8348c26510e6f14"
};
var SDK='https://www.gstatic.com/firebasejs/10.14.1/';
var A=null,F=null,fb=null,ready=null,unsub=null,syncing=false,lastPull=0;
/* true once Firebase has told us whether a saved session exists */
var authKnown=false;
/* What the sync is doing right now, so the app can show it instead of failing
   silently: off | ok | salt | viewer | signin | err */
var SYNC={state:'off',why:'',at:0,pushed:0,pulled:0,err:''};
function setSync(state,why,extra){
  SYNC.state=state;SYNC.why=why||'';
  if(state==='ok')SYNC.at=Date.now();
  if(extra){if(extra.pushed!=null)SYNC.pushed=extra.pushed;if(extra.pulled!=null)SYNC.pulled=extra.pulled;if(extra.err)SYNC.err=extra.err}
  try{if(state==='ok')localStorage.setItem('c1_last_sync',String(SYNC.at))}catch(e){}
}
var V=null;   /* vault api, set by the app */

function rnd(n){var a=new Uint8Array(n);crypto.getRandomValues(a);return a}
function b64u(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}

function load(){
  if(ready)return ready;
  ready=Promise.all([
    import(SDK+'firebase-app.js'),
    import(SDK+'firebase-auth.js'),
    import(SDK+'firebase-firestore.js')
  ]).then(function(m){
    fb={app:m[0],auth:m[1],db:m[2]};
    var app=fb.app.initializeApp(CFG);
    A=fb.auth.getAuth(app);
    F=fb.db.getFirestore(app);
    if(fb.db.enableIndexedDbPersistence){try{fb.db.enableIndexedDbPersistence(F)}catch(e){}}
    return {A:A,F:F,fb:fb};
  });
  return ready;
}

/* ------------------------------------------------------------------ ui */
function css(){
  if(document.getElementById('ccss'))return;
  var st=document.createElement('style');st.id='ccss';
  st.textContent=
   '#cgate{position:fixed;inset:0;z-index:99998;background:#f7f4ef;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:8vh 16px 30px;direction:rtl}'+
   '#cgate .c-card{background:#fff;border:1px solid #e7e0d6;border-radius:18px;box-shadow:0 18px 40px -26px rgba(13,28,46,.45);max-width:400px;width:100%;padding:24px 20px;text-align:center}'+
   '#cgate h1{font-size:17px;font-weight:800;margin:4px 0 6px;color:#0d1c2e}'+
   '#cgate .c-sub{font-size:12px;color:#8a8f98;margin-bottom:14px;line-height:1.8}'+
   '#cgate .c-lab{font-size:12.5px;color:#5b6470;font-weight:700;text-align:right;margin:10px 2px 6px}'+
   '#cgate input{width:100%;box-sizing:border-box;border:1px solid #ded7cc;border-radius:12px;padding:13px 14px;font-size:15px;font-family:inherit;background:#fbf9f6;text-align:right;direction:ltr}'+
   '#cgate .c-btn{width:100%;box-sizing:border-box;border:0;border-radius:13px;padding:14px;font-size:15px;font-weight:800;font-family:inherit;background:#0d1c2e;color:#fff;margin-top:12px}'+
   '#cgate .c-btn.ghost{background:#fff;color:#0d1c2e;border:1px solid #ded7cc;margin-top:8px}'+
   '#cgate .c-err{color:#a3281f;font-size:12.5px;font-weight:700;min-height:18px;margin:8px 0 0}'+
   '#cgate .c-note{font-size:11.5px;color:#8a8f98;line-height:1.8;margin-top:10px}';
  document.head.appendChild(st);
}
function gate(html){
  css();
  var g=document.getElementById('cgate');
  if(!g){g=document.createElement('div');g.id='cgate';document.body.appendChild(g)}
  g.innerHTML='<div class="c-card"><img src="https://www.connect-cont.com/logo-icon-180.png" alt="" style="width:56px;height:56px;border-radius:16px;background:#fff;padding:5px;box-shadow:0 6px 18px -8px rgba(13,28,46,.4)"><h1>حساب كونكت ون</h1>'+html+'</div>';
  return g;
}
function closeGate(){var g=document.getElementById('cgate');if(g)g.parentNode.removeChild(g)}
function $(id){return document.getElementById(id)}
function cerr(m){var e=$('cErr');if(e)e.textContent=m}

/* --------------------------------------------------------------- sign in */
function signInScreen(onDone){
  gate('<div class="c-lab">الإيميل</div><input id="cMail" type="email" autocomplete="username" placeholder="you@gmail.com">'+
    '<div class="c-lab">الباسورد</div><input id="cPass" type="password" autocomplete="current-password" placeholder="••••••••">'+
    '<div class="c-err" id="cErr"></div>'+
    '<button class="c-btn" id="cGo">تسجيل الدخول</button>'+
    '<button class="c-btn ghost" id="cSignup">إنشاء حساب</button>');
  var m=$('cMail'),pw=$('cPass');
  function creds(){var e=m.value.trim(),p=pw.value;if(!e||!p){cerr('اكتب الإيميل والباسورد');return null}return {e:e,p:p}}
  $('cGo').onclick=function(){
    var c=creds();if(!c)return;
    cerr('');$('cGo').disabled=true;$('cGo').textContent='بيدخل…';
    load().then(function(){return fb.auth.signInWithEmailAndPassword(A,c.e,c.p)})
      .then(function(cred){closeGate();if(onDone)onDone(cred.user,c.p)})
      .catch(function(e){$('cGo').disabled=false;$('cGo').textContent='تسجيل الدخول';cerr(authMsg(e))});
  };
  $('cSignup').onclick=function(){
    var c=creds();if(!c)return;
    if(c.p.length<6){cerr('الباسورد ٦ حروف على الأقل');return}
    cerr('');$('cSignup').disabled=true;$('cSignup').textContent='بيعمل الحساب…';
    load().then(function(){return fb.auth.createUserWithEmailAndPassword(A,c.e,c.p)})
      .then(function(cred){closeGate();if(onDone)onDone(cred.user,c.p)})
      .catch(function(e){$('cSignup').disabled=false;$('cSignup').textContent='إنشاء حساب';cerr(authMsg(e))});
  };
  if(m)m.focus();
}
function authMsg(e){
  var c=(e&&e.code)||'';
  if(c.indexOf('invalid-credential')>=0||c.indexOf('wrong-password')>=0||c.indexOf('user-not-found')>=0)return 'الإيميل أو كلمة السر غلط';
  if(c.indexOf('email-already-in-use')>=0)return 'الإيميل ده عليه حساب بالفعل — اضغط دخول';
  if(c.indexOf('weak-password')>=0)return 'كلمة سر الحساب ضعيفة';
  if(c.indexOf('network')>=0)return 'مفيش نت — جرّب لما ترجع الشبكة';
  if(c.indexOf('operation-not-allowed')>=0)return 'تسجيل الدخول بالإيميل مش مفعّل في المشروع';
  if(c.indexOf('unauthorized-domain')>=0)return 'الدومين مش مسموح في إعدادات Firebase';
  return 'حصلت مشكلة في الدخول — جرّب تاني';
}

/* ------------------------------------------------------------ account io */
/* One dataset for both logins: the personal Gmail account opens the work
   account's data (XxUuw...) instead of its own old copy. That copy stays in
   Firestore untouched as an archive; nothing is mirrored, there is one set. */
var DATA_UID={'nRjO6Pfv2bMxD5480HwrrKN91ta2':'XxUuwJCtTjZgGlSM3pEDOiwKPJ83'};
function dataUid(user){var u=(user&&user.uid)||'';return DATA_UID[u]||u}
function accRef(uid){return fb.db.doc(F,'acc/'+uid)}
function recRef(uid,docId){return fb.db.doc(F,'acc/'+uid+'/r/'+docId)}
function devRef(uid,devId){return fb.db.doc(F,'acc/'+uid+'/dev/'+devId)}
function devId(){
  var k='c1_dev';
  var v=null;try{v=localStorage.getItem(k)}catch(e){}
  if(!v){v='d'+Math.random().toString(36).slice(2,10)+Date.now().toString(36);try{localStorage.setItem(k,v)}catch(e){}}
  return v;
}
function deviceName(){
  var ua=navigator.userAgent||'';
  if(/Android/i.test(ua))return 'موبايل أندرويد';
  if(/iPhone|iPad/i.test(ua))return 'آيفون';
  if(/Windows/i.test(ua))return 'كمبيوتر ويندوز';
  if(/Mac/i.test(ua))return 'ماك';
  return 'جهاز';
}

/* one password for everything: the password typed at sign-in becomes the data key.
   A store that is already open is simply re-encrypted under it; a locked one is
   opened with it, and if it was made with an older data password we ask for that
   one once, then re-encrypt and verify before anything is swapped. */
function unify(pw){
  return ensureSalt().then(function(salt){
    /* The account's salt is the company's key: this device joins it rather than
       re-pointing the account at its own salt (which used to orphan the records
       the other devices had already pushed). */
    if(V.salt()&&salt&&V.salt()!==salt){
      return V.resalt(pw,salt).then(function(r){
        if(r&&r.ok)return salt;
        setSync('salt','salt');
        return null;
      });
    }
    return salt;
  }).then(function(salt){
    if(!salt)return {ok:false,why:'salt'};
    if(V.isOpen())return V.rekey(pw).then(function(r){return r.ok?{ok:true,rekeyed:true}:r});
    return V.openWithPassword(pw,salt).then(function(r){
      if(r.ok)return r;
      return askOldPassword().then(function(old){
        if(!old)return {ok:false,why:'cancelled'};
        return V.openWithPassword(old,V.salt()).then(function(r2){
          if(!r2.ok)return {ok:false,why:'old'};
          return V.rekey(pw).then(function(r3){return r3.ok?{ok:true,rekeyed:true,migrated:true}:r3});
        });
      });
    });
  });
}
function ensureSalt(){
  return fb.db.getDoc(accRef(dataUid(A.currentUser))).then(function(snap){
    if(snap.exists()&&snap.data().salt)return snap.data().salt;
    var s=V.salt()||b64u(rnd(16));
    return fb.db.setDoc(accRef(dataUid(A.currentUser)),{salt:s,createdAt:Date.now()},{merge:true}).then(function(){return s});
  });
}
function askOldPassword(){
  return new Promise(function(res){
    gate('<div class="c-sub">الجهاز ده متشفر بباسورد البيانات القديم. اكتبه مرة أخيرة، وبعدها باسورد الحساب هو اللي هيفتح كل حاجة.</div>'+
      '<div class="c-lab">باسورد البيانات القديم</div><input id="cOld" type="password" autocomplete="current-password" placeholder="••••••••">'+
      '<div class="c-err" id="cErr"></div>'+
      '<button class="c-btn" id="cOldGo">كمّل</button>'+
      '<button class="c-btn ghost" id="cOldSkip">إلغاء</button>');
    var i=$('cOld');if(i)i.focus();
    $('cOldGo').onclick=function(){var v=i.value||'';if(!v){cerr('اكتب الباسورد');return}closeGate();res(v)};
    $('cOldSkip').onclick=function(){closeGate();res(null)};
  });
}

/* ensure the account document exists and its salt matches this device */
function ensureAccount(user){
  return fb.db.getDoc(accRef(dataUid(user))).then(function(snap){
    if(!snap.exists()){
      return fb.db.setDoc(accRef(dataUid(user)),{salt:V.salt(),createdAt:Date.now()}).then(function(){
        return {salt:V.salt(),created:true};
      });
    }
    return {salt:snap.data().salt||'',created:false};
  });
}

/* push every record whose stamp is newer than the last push */
function pushAll(user){
  var state=V.state();
  var stamp=state.__shadow?state:null;
  var docs=[],del=state.__del||{};
  var cols=window.SYNCMERGE?SYNCMERGE.COLLECTIONS:[];
  var base=+state.updatedAt||Date.now();
  cols.forEach(function(c){
    (state[c]||[]).forEach(function(r){
      if(!r||!r.id)return;
      docs.push({id:c+'_'+r.id,col:c,u:+r.u||base,rec:r});
    });
    var d=del[c]||{};
    Object.keys(d).forEach(function(id){docs.push({id:c+'_'+id,col:c,u:+d[id]||base,del:true})});
  });
  if(!docs.length)return Promise.resolve(0);
  var batch=fb.db.writeBatch(F);
  return V.encryptMany(docs.map(function(d){return d.del?{del:true}:d.rec})).then(function(cts){
    docs.forEach(function(d,i){
      var payload={col:d.col,u:d.u,ct:cts[i]};
      if(d.del)payload.del=true;
      batch.set(recRef(dataUid(user),d.id),payload);
    });
    return batch.commit().then(function(){return docs.length});
  });
}

/* pull records newer than what we already have, decrypt, merge, save */
function pullSince(user,since){
  var q=fb.db.query(fb.db.collection(F,'acc/'+dataUid(user)+'/r'),fb.db.where('u','>',since||0),fb.db.orderBy('u'),fb.db.limit(400));
  return fb.db.getDocs(q).then(function(sn){
    if(sn.empty)return {count:0,last:since||0};
    var rows=[],last=since||0;
    sn.forEach(function(d){var x=d.data();rows.push({id:d.id,col:x.col,u:x.u,ct:x.ct,del:!!x.del});last=Math.max(last,+x.u||0)});
    return V.decryptMany(rows.map(function(r){return r.ct})).then(function(objs){
      var remote={state:{},del:{}};
      rows.forEach(function(r,i){
        var o=objs[i];
        if(r.del){remote.del[r.col]=remote.del[r.col]||{};remote.del[r.col][r.id.slice(r.col.length+1)]=r.u;return}
        remote.state[r.col]=remote.state[r.col]||[];
        remote.state[r.col].push(o);
      });
      V.merge(remote);
      return {count:rows.length,last:last};
    });
  });
}

function touchDevice(user){
  return fb.db.setDoc(devRef(dataUid(user),devId()),{name:deviceName(),ua:(navigator.userAgent||'').slice(0,120),seen:Date.now()},{merge:true}).catch(function(){});
}
function listDevices(user){
  return fb.db.getDocs(fb.db.collection(F,'acc/'+dataUid(user)+'/dev')).then(function(sn){
    var out=[];sn.forEach(function(d){var x=d.data();out.push({id:d.id,name:x.name||'جهاز',seen:x.seen||0,thisOne:d.id===devId()})});
    out.sort(function(a,b){return (b.seen||0)-(a.seen||0)});return out;
  });
}
function removeDevice(user,id){return fb.db.deleteDoc(devRef(dataUid(user),id))}

/* ------------------------------------------------------------------ api */
/* ------------------------------------------------- settings card */
function fmt(ts){try{var d=new Date(ts);return d.toLocaleString('ar-EG',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
function lastSync(v){try{localStorage.setItem('c1_last_sync',String(v||Date.now()))}catch(e){}}
function lastSyncAt(){try{return +(localStorage.getItem('c1_last_sync')||0)}catch(e){return 0}}

/* fingerprint: one line in the account row, on or off */
function drawBioRow(host){
  var b=host.querySelector('#cBio'),s=host.querySelector('#cBioS');
  if(!b||!s)return;
  var W=window.VAULT;
  if(!W||!W.bioSupported||!window.PublicKeyCredential||!navigator.credentials){b.style.display='none';return}
  function paint(){s.textContent=W.bioOn()?'مفعّل':'مقفول'}
  paint();
  b.onclick=function(){
    if(W.bioOn()){
      if(!confirm('تقفل فتح البصمة؟ كلمة السر هتفضل زي ما هي.'))return;
      W.bioDisable();paint();return;
    }
    s.textContent='بيسجّل…';
    W.bioEnable().then(function(r){
      if(r&&r.ok){paint();return}
      paint();
      if(r&&r.why==='noplat')alert('الجهاز ده ماعندوش بصمة متاحة للمتصفح');
      else if(r&&r.why!=='NotAllowedError')alert('البصمة ماتسجلاتش — جرّب تاني');
    });
  };
}

/* ------------------------------------------------------- change password --
   One flow: the current password is checked against the store, the store is
   re-encrypted under the new one (with a read-back inside rekey), every synced
   record is re-encrypted and pushed with the new key, and only then does the
   account password change. If the account refuses, the local key is rolled back
   so the account and the data never point at different keys. */
function changePassword(oldP,newP){
  if(!V&&window.VAULT)V=window.VAULT;
  var u=A&&A.currentUser;
  return V.checkPassword(oldP).then(function(ok){
    if(!ok)return {ok:false,why:'old'};
    return V.rekey(newP).then(function(r){
      if(!r.ok)return {ok:false,why:'rekey'};
      return pushAll(u).catch(function(){}).then(function(){
        return updatePassword(oldP,newP).then(function(r2){
          if(r2&&r2.ok)return {ok:true};
          return V.rekey(oldP).then(function(){return pushAll(u)}).catch(function(){}).then(function(){
            return {ok:false,why:'auth'};
          });
        });
      });
    });
  }).catch(function(){return {ok:false,why:'err'}});
}

function passwordSheet(){
  var S=window.__APP_SHEET__,C=window.__APP_CLOSE_SHEET__,T=window.__APP_TOAST__;
  if(!S)return;
  var body=''+
    '<label class="f"><span>كلمة السر الحالية</span><input id="cpOld" type="password" autocomplete="current-password" placeholder="••••••••"></label>'+
    '<label class="f"><span>كلمة السر الجديدة</span><input id="cpNew" type="password" autocomplete="new-password" placeholder="••••••••"></label>'+
    '<label class="f"><span>تأكيد كلمة السر الجديدة</span><input id="cpNew2" type="password" autocomplete="new-password" placeholder="••••••••"></label>'+
    '<div class="xs" id="cpMsg" style="margin:2px 2px 10px;min-height:17px;font-weight:700;color:#a3281f"></div>'+
    '<div class="xs muted" style="line-height:1.7">كلمة السر دي بتحمي كل حاجة: بتفتح حسابك وبتفك تشفير البيانات. لو نسيتها مفيش استرجاع.</div>';
  S('تغيير كلمة السر',body,'<button class="btn primary wide" id="cpGo">تغيير كلمة السر</button>');
  var msg=document.getElementById('cpMsg');
  function say(t){if(msg)msg.textContent=t||''}
  var go=document.getElementById('cpGo');
  if(go)go.onclick=function(){
    var o=(document.getElementById('cpOld')||{}).value||'';
    var n=(document.getElementById('cpNew')||{}).value||'';
    var n2=(document.getElementById('cpNew2')||{}).value||'';
    if(!o||!n||!n2){say('اكمل الخانات التلاتة');return}
    if(n!==n2){say('كلمة السر الجديدة وتأكيدها مش زي بعض');return}
    if(n.length<8){say('كلمة السر الجديدة ٨ حروف على الأقل');return}
    if(n===o){say('كلمة السر الجديدة زي القديمة');return}
    say('');go.disabled=true;go.textContent='بيغيّر…';
    changePassword(o,n).then(function(r){
      go.disabled=false;go.textContent='تغيير كلمة السر';
      if(r&&r.ok){
        if(C)C();
        if(T)T('اتغيرت — البيانات كلها اتقفلت بالمفتاح الجديد');
        return;
      }
      if(r&&r.why==='old')say('كلمة السر الحالية غلط');
      else if(r&&r.why==='auth')say('الجهاز اتغير بس الحساب مارضيش — جرّب تاني، بياناتك زي ما هي');
      else say('حصلت مشكلة — جرّب تاني');
    });
  };
  var f1=document.getElementById('cpOld');if(f1)f1.focus();
}

function escHtml(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function copyText(t){
  try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t);alert('اتنسخ — ابعته لخليل');return}}catch(e){}
  prompt('انسخ المفتاح:',t);
}
function drawShareOwner(sh){
  var k=shareKeyGet();
  var rightAcct=(A&&A.currentUser&&String(A.currentUser.email||'').toLowerCase()==='ayman.darwesh22@gmail.com');
  sh.innerHTML='<div class="xs" style="font-weight:800;margin-bottom:6px">مشاركة للعرض</div>'+
    (rightAcct?'':'<div class="xs" style="color:#a3281f;font-weight:700;line-height:1.7;margin-bottom:6px">المشاركة بتشتغل من حساب ayman.darwesh22@gmail.com بس — انت دلوقتي داخل بـ'+escHtml(A&&A.currentUser?A.currentUser.email:'')+'</div>')+
    '<div id="shStat" class="xs muted">…</div><div id="shBox" style="margin-top:8px"></div>';
  shareStatus().then(paint);
  function paint(st){
    var s1=sh.querySelector('#shStat');
    if(s1)s1.textContent=st.on?('المشاركة مفعّلة'+(st.at?(' — آخر تحديث '+fmt(st.at)):'')):(st.exists?'المشاركة متوقفة':'المشاركة مقفولة');
    var box=sh.querySelector('#shBox'); if(!box)return;
    if(!shareKeyGet()){
      box.innerHTML='<button class="btn primary" id="shOn" style="width:100%;padding:11px;font-size:13px">🔗 تفعيل المشاركة وإنشاء مفتاح</button>'+
        '<div class="xs muted" style="margin-top:6px;line-height:1.7">هيتولد مفتاح مشاهدة تبعته لخليل مرة واحدة. أي تعديل عندك بعد كده بيظهر عنده قراءة فقط.</div>';
      box.querySelector('#shOn').onclick=function(){
        var bt=this;bt.disabled=true;bt.textContent='بيجهّز…';
        if(!A||!A.currentUser){bt.disabled=false;bt.textContent='🔗 تفعيل المشاركة وإنشاء مفتاح';alert('مش مسجل دخول — اعمل دخول الأول');return}
        A.currentUser.getIdToken(true).catch(function(){return null}).then(function(tk){
          if(!tk){bt.disabled=false;bt.textContent='🔗 تفعيل المشاركة وإنشاء مفتاح';alert('الجلسة انتهت — اعمل خروج وادخل تاني بنفس الإيميل والباسورد');return null}
          return shareEnable().then(function(r){
          if(!r.ok){bt.disabled=false;bt.textContent='🔗 تفعيل المشاركة وإنشاء مفتاح';alert('مش قادر أفعّل المشاركة — جرّب تاني\nالكود: '+(r.why||'?'));return}
          paint({on:true,at:Date.now()});
          });
        });
      };
      return;
    }
    k=shareKeyGet();
    box.innerHTML='<div class="xs" style="font-weight:800;margin-bottom:4px">مفتاح المشاهدة (ابعته لخليل)</div>'+
      '<div style="direction:ltr;text-align:center;font-family:monospace;font-size:13px;font-weight:800;background:#f3efe8;border-radius:10px;padding:9px;letter-spacing:1px">'+escHtml(k)+'</div>'+
      '<div style="display:flex;gap:8px;margin-top:8px"><button class="btn" id="shCopy" style="flex:1;padding:9px;font-size:12.5px">نسخ المفتاح</button><button class="btn" id="shOff" style="flex:1;padding:9px;font-size:12.5px">إيقاف المشاركة</button></div>'+
      '<button class="btn" id="shNow" style="width:100%;margin-top:8px;padding:9px;font-size:12.5px">تحديث النسخة الآن</button>';
    var c=box.querySelector('#shCopy');if(c)c.onclick=function(){copyText(k)};
    var o=box.querySelector('#shOff');if(o)o.onclick=function(){
      if(!confirm('إيقاف المشاركة؟ خليل مش هيشوف أي حاجة بعد كده.'))return;
      shareDisable().then(function(){shareKeySet('');shareStatus().then(paint)});
    };
    var n=box.querySelector('#shNow');if(n)n.onclick=function(){
      var bt=this;bt.disabled=true;bt.textContent='بيحدّث…';
      sharePublish().then(function(r){bt.disabled=false;bt.textContent='تحديث النسخة الآن';alert(r.ok?'النسخة اتحدّثت':'مش قادر أحدّث — جرّب تاني')});
    };
  }
}
function drawShareViewer(sh){
  sh.innerHTML='<div class="xs" style="font-weight:800;margin-bottom:6px">حساب مشاهدة</div>'+
    '<div class="xs muted" style="line-height:1.7;margin-bottom:8px">انت داخل بوضع العرض فقط — التعديل مقفول.</div>'+
    '<div class="xs" style="font-weight:700;margin-bottom:4px">مفتاح المشاهدة</div>'+
    '<input id="shVK" value="'+escHtml(shareKeyGet())+'" style="width:100%;box-sizing:border-box;border:1px solid #ded7cc;border-radius:10px;padding:10px;font-size:13px;text-align:center;direction:ltr">'+
    '<button class="btn primary" id="shVGo" style="width:100%;margin-top:8px;padding:10px;font-size:12.5px">فتح / تحديث البيانات</button>';
  var b=sh.querySelector('#shVGo');if(b)b.onclick=function(){
    var v=(sh.querySelector('#shVK').value||'').trim().toUpperCase();
    if(!v)return;
    var bt=this;bt.disabled=true;bt.textContent='بيفتح…';
    viewerLoad(v).then(function(r){
      if(r.ok){shareKeySet(v);alert('البيانات اتحدّثت');location.reload();return}
      bt.disabled=false;bt.textContent='فتح / تحديث البيانات';
      alert(r.why==='off'?'المشاركة متوقفة دلوقتي':'المفتاح غلط — جرّب تاني');
    });
  };
}

function drawBackupBox(sh){
  var m=bakMeta();
  sh.innerHTML='<div class="xs" style="font-weight:800;margin-bottom:6px">النسخ الاحتياطية اليومية</div>'+
    '<div id="bkStat" class="xs muted">آخر نسخة: '+(m.at?fmtDT(m.at):'لسه معملهاش')+'</div>'+
    (m.err?'<div class="xs" style="color:#a3281f;font-weight:700;margin-top:4px">آخر محاولة فشلت ('+escHtml(m.err)+')</div>':'')+
    '<button class="btn" id="bkList" style="width:100%;margin-top:8px;padding:9px;font-size:12.5px">استرجاع نسخة</button>'+
    '<div id="bkItems" style="margin-top:8px"></div>';
  sh.querySelector('#bkList').onclick=function(){
    var box=sh.querySelector('#bkItems');
    box.innerHTML='<div class="xs muted">بيجيب القائمة…</div>';
    bakList().then(function(list){
      if(!list.length){box.innerHTML='<div class="xs muted">مفيش نسخ لسه</div>';return}
      box.innerHTML=list.map(function(x){
        return '<div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #efe9e0">'+
          '<div class="xs" style="flex:1">'+escHtml(fmtDT(x.at))+'</div>'+
          '<button class="btn" data-bk="'+escHtml(x.day)+'" style="padding:6px 10px;font-size:11.5px">استرجاع</button></div>';
      }).join('');
      [].slice.call(box.querySelectorAll('[data-bk]')).forEach(function(b){
        b.onclick=function(){
          var day=b.getAttribute('data-bk');
          if(!confirm('استرجاع نسخة '+day+'؟ البيانات الحالية هتتستبدل.'))return;
          b.disabled=true;b.textContent='بيرجع…';
          bakRestore(day).then(function(r){
            if(r.ok){alert('رجعت — هيعيد تحميل التطبيق');location.reload();return}
            b.disabled=false;b.textContent='استرجاع';alert('مش قادر أرجّع النسخة ('+(r.why||'?')+')');
          });
        };
      });
    });
  };
}

function mountSettings(host,after){
  if(!host)return;
  host.innerHTML='<div class="xs muted">بيتحقق…</div>';
  load().then(function(){
    var u=A.currentUser;
    if(!u){host.innerHTML='';return}
    host.innerHTML='<div class="row" style="gap:8px;align-items:flex-start">'+
      '<div class="grow"><div class="xs" style="font-weight:700">'+u.email+'</div>'+
      '<div style="margin-top:5px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">'+
      '<button id="cPass" style="padding:0;border:0;background:none;font-family:inherit;font-size:11.5px;font-weight:700;color:var(--ink2);text-decoration:underline;cursor:pointer">تغيير كلمة السر</button>'+
      '<button id="cBio" style="padding:0;border:0;background:none;font-family:inherit;font-size:11.5px;font-weight:700;color:var(--ink2);text-decoration:underline;cursor:pointer">فتح بالبصمة: <span id="cBioS">…</span></button>'+
      '</div></div>'+
      '<button class="btn" id="cOut" style="padding:8px 14px;font-size:12.5px">خروج</button></div>';
    var cp=host.querySelector('#cPass');
    if(cp)cp.onclick=passwordSheet;
    var shBox=document.createElement('div');
    shBox.style.marginTop='14px';shBox.style.borderTop='1px solid #e7e0d6';shBox.style.paddingTop='12px';
    host.appendChild(shBox);
    if(isOwnerEmail(u.email)){
      drawShareOwner(shBox);
      var bkBox=document.createElement('div');
      bkBox.style.marginTop='14px';bkBox.style.borderTop='1px solid #e7e0d6';bkBox.style.paddingTop='12px';
      host.appendChild(bkBox);drawBackupBox(bkBox);
    } else drawShareViewer(shBox);
    drawBioRow(host);
    host.querySelector('#cOut').onclick=function(){
      if(!confirm('خروج من الحساب؟ البيانات على الجهاز زي ما هي، وهتحتاج تدخل تاني.'))return;
      CLOUD.signOut().then(function(){
        if(V&&V.signOutLocal)V.signOutLocal();
        else{host.innerHTML='';if(after)after()}
      });
    };
  }).catch(function(){host.innerHTML=''});
}

/* called with the password just typed at sign-in: it becomes the data key */
function afterSignIn(user,pw,after){
  authKnown=true;
  try{localStorage.setItem('c1_ok','1')}catch(e){}
  if(!V&&window.VAULT)V=window.VAULT;
  if(user&&!isOwnerEmail(user.email))return viewerEnter(pw).then(function(r){if(after)after();return r});
  return unify(pw).then(function(r){
    if(!r.ok){
      alert(r.why==='old'?'باسورد البيانات القديمة غلط — البيانات زي ما هي، جرّب تاني.'
                          :r.why==='salt'?'البيانات على الجهاز ده متشفرة بكلمة سر مختلفة عن الحساب. سجّل خروج وادخل بكلمة سر الحساب، أو من الإعدادات اعمل نسخة احتياطية قبل أي حاجة.'
                          :'مش قادر أفتح البيانات بالباسورد ده.');
      return {ok:false,why:r.why};
    }
    V.start();   /* opens the app; startApp is idempotent */
    return CLOUD.start(user).then(function(){
      lastSync(Date.now());
      if(after)after();
      return {ok:true,rekeyed:!!r.rekeyed,migrated:!!r.migrated};
    });
  });
}
function updatePassword(oldP,newP){
  return load().then(function(){
    var u=A.currentUser;
    if(!u)return {ok:true,noauth:true};
    var cred=fb.auth.EmailAuthProvider.credential(u.email,oldP);
    return fb.auth.reauthenticateWithCredential(u,cred).then(function(){
      return fb.auth.updatePassword(u,newP);
    }).then(function(){return {ok:true}}).catch(function(e){return {ok:false,err:(e&&e.code)||'err'}});
  });
}

/* --------------------------------------------------- viewer sharing */
var OWNER_EMAILS=['ayman.darwesh22@gmail.com','ayman.darwesh@connect-cont.com'];
var SHARE_OWNER='nRjO6Pfv2bMxD5480HwrrKN91ta2';
var SHARE_LS='c1_share_key';

function isOwnerEmail(e){return OWNER_EMAILS.indexOf(String(e||'').toLowerCase())>=0}
function ownerUidNow(){return (A&&A.currentUser&&A.currentUser.uid)||SHARE_OWNER}
function dataUidNow(){return (A&&A.currentUser)?dataUid(A.currentUser):SHARE_OWNER}
function shareRef(){return fb.db.doc(F,'share/'+ownerUidNow())}
function shareKeyGet(){try{return localStorage.getItem(SHARE_LS)||''}catch(e){return ''}}
function shareKeySet(v){try{if(v)localStorage.setItem(SHARE_LS,v);else localStorage.removeItem(SHARE_LS)}catch(e){}}
function newViewerKey(){
  var A='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',b=rnd(20),s='';
  for(var i=0;i<20;i++)s+=A[b[i]%A.length];
  return s.slice(0,5)+'-'+s.slice(5,10)+'-'+s.slice(10,15)+'-'+s.slice(15,20);
}
function unb64(s){
  var t=String(s||'').replace(/-/g,'+').replace(/_/g,'/');
  while(t.length%4)t+='=';
  var bin=atob(t),a=new Uint8Array(bin.length);
  for(var i=0;i<bin.length;i++)a[i]=bin.charCodeAt(i);
  return a;
}
function deriveShare(pass,saltBytes){
  var enc=new TextEncoder();
  return crypto.subtle.importKey('raw',enc.encode(String(pass||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase()),{name:'PBKDF2'},false,['deriveKey'])
    .then(function(base){return crypto.subtle.deriveKey({name:'PBKDF2',salt:saltBytes,iterations:250000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])});
}
function shareEncrypt(key,obj){
  var iv=rnd(12);
  return crypto.subtle.encrypt({name:'AES-GCM',iv:iv},key,new TextEncoder().encode(JSON.stringify(obj))).then(function(ct){
    return {iv:b64u(iv),ct:b64u(ct)};
  });
}
function shareDecrypt(key,ivB64,ctB64){
  return crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(ivB64)},key,unb64(ctB64)).then(function(pt){
    return JSON.parse(new TextDecoder().decode(pt));
  });
}
function sharePublish(){
  var k=shareKeyGet();
  if(!k||!A||!A.currentUser)return Promise.resolve({ok:false,why:'nokey'});
  var state=V.state()||{},salt=rnd(16);
  return deriveShare(k,salt).then(function(key){
    return shareEncrypt(key,state).then(function(e){
      return fb.db.setDoc(shareRef(),{on:true,salt:b64u(salt),iv:e.iv,ct:e.ct,at:Date.now(),by:A.currentUser.email});
    });
  }).then(function(){return {ok:true}}).catch(function(err){return {ok:false,why:(err&&err.code)||'err'}});
}
var shareTimer=null;
function shareSync(){
  try{
    if(!A||!A.currentUser||!isOwnerEmail(A.currentUser.email))return;
    if(!shareKeyGet())return;
    clearTimeout(shareTimer);
    shareTimer=setTimeout(function(){sharePublish()},2500);
  }catch(e){}
}
function shareEnable(){
  var k=newViewerKey();
  shareKeySet(k);
  return sharePublish().then(function(r){return r.ok?{ok:true,key:k}:r});
}
function shareDisable(){
  shareKeySet('');
  return fb.db.setDoc(shareRef(),{on:false,ct:null,at:Date.now()},{merge:true})
    .then(function(){return {ok:true}}).catch(function(e){return {ok:false,err:(e&&e.code)||'err'}});
}
function shareStatus(){
  return fb.db.getDoc(shareRef()).then(function(s){
    var d=s.exists()?s.data():{};
    return {exists:s.exists(),on:!!d.on,at:d.at||0};
  }).catch(function(){return {exists:false,on:false}});
}
function readOnlyOn(){
  window.__READONLY=true;
  try{document.body.classList.add('ro')}catch(e){}
  var b=document.getElementById('roBar');
  if(!b){
    b=document.createElement('div');b.id='roBar';
    b.setAttribute('style','position:fixed;top:0;left:0;right:0;z-index:9999;background:#0d1c2e;color:#fff;font-family:inherit;font-size:12px;font-weight:800;text-align:center;padding:7px 10px;direction:rtl');
    b.textContent='وضع العرض فقط — البيانات للقراءة، والتعديل مقفول';
    document.body.appendChild(b);
    try{document.body.style.paddingTop='32px'}catch(e){}
  }
}
function viewerApply(state){
  readOnlyOn();
  V.merge({state:state||{},del:{}});
  V.save();
  V.start();
}
function viewerLoad(key){
  var ids=[SHARE_OWNER,'XxUuwJCtTjZgGlSM3pEDOiwKPJ83'];
  function tryAt(i){
    if(i>=ids.length)return Promise.resolve({ok:false,why:'off'});
    return fb.db.getDoc(fb.db.doc(F,'share/'+ids[i])).then(function(s){
      if(!s.exists())return tryAt(i+1);
      var d=s.data();
      if(!d.on||!d.ct)return tryAt(i+1);
      return deriveShare(key,unb64(d.salt)).then(function(k){
        return shareDecrypt(k,d.iv,d.ct).then(function(st){viewerApply(st);return {ok:true}});
      });
    }).catch(function(e){return {ok:false,why:(e&&e.code)||'err'}});
  }
  return tryAt(0);
}
function viewerKeyGate(cb){
  gate('<div class="c-sub">انت داخل بحساب مشاهدة. اكتب مفتاح المشاهدة اللي بعتهولك صاحب الحساب مرة واحدة، وهيتحفظ على الجهاز ده.</div>'+
    '<div class="c-lab">مفتاح المشاهدة</div><input id="cVK" type="text" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX" style="text-align:center;direction:ltr;letter-spacing:1px">'+
    '<div class="c-err" id="cErr"></div>'+
    '<button class="c-btn" id="cVKGo">فتح</button>');
  var i=$('cVK');if(i)i.focus();
  $('cVKGo').onclick=function(){
    var v=(i.value||'').trim().toUpperCase();
    if(v.length<8){cerr('المفتاح مش كامل');return}
    $('cVKGo').disabled=true;$('cVKGo').textContent='بيفتح…';
    viewerLoad(v).then(function(r){
      if(r.ok){shareKeySet(v);closeGate();cb&&cb(true);return}
      $('cVKGo').disabled=false;$('cVKGo').textContent='فتح';
      cerr(r.why==='off'?'المشاركة متوقفة دلوقتي — كلّم صاحب الحساب':'المفتاح غلط — جرّب تاني');
    });
  };
}
function viewerEnter(pw){
  if(!V&&window.VAULT)V=window.VAULT;
  var open=V.hasStore()?V.openWithPassword(pw,V.salt()):V.openWithPassword(pw,b64u(rnd(16)));
  return open.then(function(r){
    if(!r.ok)return {ok:false,why:'pw'};
    var k=shareKeyGet();
    if(!k){viewerKeyGate();return {ok:false,why:'needkey'}}
    return viewerLoad(k).then(function(res){
      if(res.ok)return {ok:true};
      if(res.why==='off'){alert('المشاركة متوقفة دلوقتي — كلّم صاحب الحساب.');return res}
      viewerKeyGate();
      return {ok:false,why:'needkey'};
    });
  });
}

/* ------------------------------------------------ daily auto backup */
var BAK_LS='c1_bak_day',BAK_AT='c1_bak_at',BAK_ERR='c1_bak_err',BAK_KEEP=7;
function todayKey(){var d=new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
function bakCol(){return fb.db.collection(F,'acc/'+dataUidNow()+'/b')}
function bakRef(day){return fb.db.doc(F,'acc/'+dataUidNow()+'/b/'+day)}
function bakMeta(){var o={day:null,at:0,err:null};try{o.day=localStorage.getItem(BAK_LS);o.at=+(localStorage.getItem(BAK_AT)||0);o.err=localStorage.getItem(BAK_ERR)}catch(e){}return o}
function autoBackup(user){
  try{
    if(!user||!isOwnerEmail(user.email))return Promise.resolve({ok:false,why:'viewer'});
    var today=todayKey(),m=bakMeta();
    if(m.day===today)return Promise.resolve({ok:true,skipped:true});
    var st=(V&&V.state)?V.state():null;
    if(!st||(!(st.staff||[]).length&&!(st.workdays||[]).length))return Promise.resolve({ok:false,why:'empty'});
    return V.encryptMany([st]).then(function(c){
      return fb.db.setDoc(bakRef(today),{day:today,at:Date.now(),ct:c[0],v:1});
    }).then(function(){
      try{localStorage.setItem(BAK_LS,today);localStorage.setItem(BAK_AT,String(Date.now()));localStorage.removeItem(BAK_ERR)}catch(e){}
      return bakPrune();
    }).then(function(){return {ok:true,made:true}})
      .catch(function(e){try{localStorage.setItem(BAK_ERR,(e&&e.code)||'err')}catch(x){}return {ok:false,why:(e&&e.code)||'err'}});
  }catch(e){return Promise.resolve({ok:false,why:'err'})}
}
function bakList(){
  return fb.db.getDocs(fb.db.query(bakCol(),fb.db.orderBy('at','desc'))).then(function(sn){
    var out=[];sn.forEach(function(d){var x=d.data();out.push({day:x.day||d.id,at:x.at||0})});
    out.sort(function(a,b){return b.at-a.at});
    return out;
  }).catch(function(){return []});
}
function bakPrune(){
  return bakList().then(function(list){
    if(list.length<=BAK_KEEP)return list;
    var extra=list.slice(BAK_KEEP);
    return Promise.all(extra.map(function(x){return fb.db.deleteDoc(bakRef(x.day)).catch(function(){})})).then(function(){return list.slice(0,BAK_KEEP)});
  }).catch(function(){return []});
}
function bakRestore(day){
  return fb.db.getDoc(bakRef(day)).then(function(s){
    if(!s.exists())return {ok:false,why:'missing'};
    var d=s.data();
    return V.decryptMany([d.ct]).then(function(objs){
      var st=objs[0];
      if(!st||!st.staff)return {ok:false,why:'bad'};
      V.set('connect_ops_v1',JSON.stringify(st));
      V.flush();
      return {ok:true};
    });
  }).catch(function(e){return {ok:false,why:(e&&e.code)||'err'}});
}
function fmtDT(ms){try{var d=new Date(ms);return d.toLocaleDateString('ar-EG',{day:'numeric',month:'short',year:'numeric'})+' — '+d.toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}

/* Read the plain `tracking` collection (written by the car-watch agent).
   Server-first so the manual refresh never shows a cached document. */
function loadTracking(){
  return load().then(function(){
    if(!A||!A.currentUser)return {ok:false,why:'signin',docs:[]};
    var col=fb.db.collection(F,'tracking');
    var req=(fb.db.getDocsFromServer||fb.db.getDocs)(col);
    return req.then(function(sn){
      var out=[];sn.forEach(function(d){var o=d.data()||{};o.__id=d.id;out.push(o)});
      return {ok:true,docs:out};
    }).catch(function(e){return {ok:false,why:(e&&e.code)||'err',docs:[]}});
  }).catch(function(e){return {ok:false,why:(e&&e.code)||'err',docs:[]}});
}
var CLOUD={
  cfg:CFG,
  front:function(onDone){
    return load().then(function(){signInScreen(onDone)}).catch(function(){
      if(V&&V.localPasswordScreen)V.localPasswordScreen();
    });
  },
  afterSignIn:afterSignIn,
  updatePassword:updatePassword,
  mountSettings:mountSettings,
  changePassword:changePassword,
  lastSyncAt:lastSyncAt,
  attach:function(vault){V=vault},
  load:load,
  currentUser:function(){return A?A.currentUser:null},
  /* Firebase restores a saved session asynchronously: right after load()
     currentUser is still null for a moment. Waiting for the first auth state
     stops the app from deciding 'not signed in' and never starting the sync. */
  /* the app hides the sync line until this is true, so it never shows a
     false 'not signed in' while the saved session is still loading */
  authKnown:function(){return authKnown},
  authReady:function(){
    return load().then(function(){
      if(A.currentUser){authKnown=true;return A.currentUser;}
      return new Promise(function(res){
        var un=A.onAuthStateChanged(function(u){authKnown=true;try{un()}catch(e){}res(u||null)},function(){authKnown=true;try{un()}catch(e){}res(null)});
      });
    }).catch(function(){return null});
  },
  signIn:function(cb){load().then(function(){signInScreen(cb)}).catch(function(){cb&&cb(null)})},
  signOut:function(){try{localStorage.removeItem('c1_ok')}catch(e){}return load().then(function(){return fb.auth.signOut()})},
  start:function(user){
    if(!user){setSync('signin','signin');return Promise.resolve({ok:false,why:'signin'})}
    if(!isOwnerEmail(user.email)){setSync('viewer','viewer');return Promise.resolve({ok:false,why:'viewer'})}
    if(unsub){unsub();unsub=null}
    touchDevice(user);
    setTimeout(function(){autoBackup(user)},5000);
    return ensureAccount(user).then(function(a){
      var mine=V.salt();
      if(a.salt&&a.salt!==mine){setSync('salt','salt');return {ok:false,why:'salt'}}
      if(!a.salt)return fb.db.setDoc(accRef(dataUid(user)),{salt:mine},{merge:true}).then(function(){return {ok:true}});
      return {ok:true};
    }).then(function(r){
      if(!r.ok)return r;
      /* pull first: a device must learn about a deletion before it pushes, or
         its stale copy overwrites the tombstone and the record comes back */
      return pullSince(user,0).then(function(p){
        lastPull=p.last;
        if(p.count)V.save();
        return pushAll(user).then(function(n){
          setSync('ok','',{pushed:n,pulled:p.count});
          return {ok:true,pushed:n,pulled:p.count};
        });
      });
    }).catch(function(e){
      setSync('err','',{err:(e&&e.code)||String((e&&e.message)||e)});
      return {ok:false,err:(e&&e.code)||'err'};
    });
  },
  sync:function(user){
    if(!user){setSync('signin','signin');return Promise.resolve({ok:false,why:'signin'})}
    if(syncing)return Promise.resolve({ok:false,why:'busy'});
    if(!isOwnerEmail(user.email)){setSync('viewer','viewer');return Promise.resolve({ok:false,why:'viewer'})}
    syncing=true;
    /* pull first, then push (see start) */
    return pullSince(user,lastPull).then(function(p){
      lastPull=p.last;
      if(p.count)V.save();
      return pushAll(user).then(function(n){
        syncing=false;
        setSync('ok','',{pushed:n,pulled:p.count});
        return {ok:true,pushed:n,pulled:p.count};
      });
    }).catch(function(e){syncing=false;setSync('err','',{err:(e&&e.code)||'err'});return {ok:false,err:(e&&e.code)||'err'}});
  },
  status:function(){return SYNC},
  /* A device whose key drifted from the account's joins the account with one
     password entry: nothing is deleted, the local store is re-encrypted under
     the account's salt and everything is pushed. */
  joinAccount:function(pw){
    var u=A&&A.currentUser;
    if(!u)return Promise.resolve({ok:false,why:'signin'});
    if(!pw)return Promise.resolve({ok:false,why:'nopw'});
    return ensureAccount(u).then(function(a){
      if(!a.salt)return {ok:false,why:'nosalt'};
      if(a.salt===V.salt())return CLOUD.start(u);
      return V.resalt(pw,a.salt).then(function(r){
        if(!r||!r.ok)return {ok:false,why:'resalt'};
        return CLOUD.start(u);
      });
    }).catch(function(e){return {ok:false,why:(e&&e.code)||'err'}});
  },
  syncNow:function(){
    var u=A&&A.currentUser;
    if(!u)return Promise.resolve({ok:false,why:'signin'});
    return CLOUD.sync(u);
  },
  accountSalt:function(){
    return load().then(function(){
      var u=A.currentUser;if(!u)return null;
      return fb.db.getDoc(accRef(u.uid)).then(function(snap){
        return snap.exists()?(snap.data().salt||null):null;
      });
    });
  },
  shareSync:shareSync,shareEnable:shareEnable,shareDisable:shareDisable,shareStatus:shareStatus,
  viewerEnter:viewerEnter,viewerLoad:viewerLoad,readOnlyOn:readOnlyOn,isOwnerEmail:isOwnerEmail,
  autoBackup:autoBackup,bakList:bakList,bakRestore:bakRestore,bakMeta:bakMeta,fmtDT:fmtDT,
  devices:listDevices,tracking:loadTracking,
  removeDevice:removeDevice,
  deviceName:deviceName
};
root.CLOUD=CLOUD;
})(typeof window!=='undefined'?window:this);
