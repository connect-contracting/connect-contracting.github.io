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
var V=null;   /* vault api, set by the app */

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
  gate('<div class="c-sub">سجّل الدخول عشان بياناتك تبقى على كل أجهزتك. الدخول ده لحسابك بس — تشفير البيانات بيفضل بكلمة السر بتاعتك.</div>'+
    '<div class="c-lab">الإيميل</div><input id="cMail" type="email" autocomplete="username" placeholder="you@gmail.com">'+
    '<div class="c-lab">كلمة سر الحساب</div><input id="cPass" type="password" autocomplete="current-password" placeholder="••••••••">'+
    '<div class="c-err" id="cErr"></div>'+
    '<button class="c-btn" id="cGo">دخول</button>'+
    '<button class="c-btn ghost" id="cSignup">أول مرة؟ اعمل حساب</button>'+
    '<button class="c-btn ghost" id="cSkip">استخدم على الجهاز ده بس</button>'+
    '<button class="c-btn ghost" id="cForgot">نسيت الباسورد؟</button>'+
    '<div class="c-note">الباسورد ده هو نفسه مفتاح تشفير البيانات. لو نسيته وعملت «نسيت كلمة السر» بالإيميل، الدخول هيرجع بس البيانات مش هتفتح — النسخة الاحتياطية المشفرة هي أمانك.</div>');
  $('cForgot').onclick=function(){
    gate('<div class="c-sub" style="color:#8c2f26;background:#fdf3f1;border:1px solid #efd3cf;border-radius:12px;padding:11px 12px;line-height:1.9;text-align:right">لو عملت إعادة تعيين للباسورد بالإيميل، الدخول بيرجع لكن البيانات القديمة مش هتفتح، لأن الباسورد القديم هو المفتاح. الطريق الآمن: استرجع من النسخة الاحتياطية المشفرة.</div>'+
      '<button class="c-btn" id="cRestore3">⬆️ استرجاع نسخة احتياطية</button>'+
      '<button class="c-btn ghost" id="cReset">ابعت إيميل إعادة التعيين على أي حال</button>'+
      '<button class="c-btn ghost" id="cBack">رجوع</button>'+
      '<div class="c-err" id="cErr"></div>');
    $('cRestore3').onclick=function(){closeGate();if(V&&V.restoreFlow)V.restoreFlow()};
    $('cReset').onclick=function(){
      var m=(document.getElementById('cMail')||{}).value||prompt('الإيميل')||'';
      if(!m){cerr('اكتب الإيميل');return}
      load().then(function(){return fb.auth.sendPasswordResetEmail(A,m)}).then(function(){
        cerr('');alert('اتبعت إيميل إعادة التعيين. افتكر: البيانات مش هتفتح بالباسورد الجديد لوحدها.');
      }).catch(function(e){cerr(authMsg(e))});
    };
    $('cBack').onclick=function(){signInScreen(window.__cloudDone)};
  };
  $('cGo').onclick=function(){
    var m=$('cMail').value.trim(),p=$('cPass').value;
    if(!m||!p){cerr('اكتب الإيميل وكلمة السر');return}
    cerr('');$('cGo').disabled=true;$('cGo').textContent='بيدخل…';
    load().then(function(){
      return fb.auth.signInWithEmailAndPassword(A,m,p);
    }).then(function(cred){
      closeGate();if(onDone)onDone(cred.user,p);
    }).catch(function(e){
      $('cGo').disabled=false;$('cGo').textContent='دخول';
      cerr(authMsg(e));
    });
  };
  $('cSignup').onclick=function(){
    var m=$('cMail').value.trim(),p=$('cPass').value;
    if(!m||!p){cerr('اكتب الإيميل وكلمة السر الأول');return}
    if(p.length<6){cerr('كلمة سر الحساب ٦ حروف على الأقل');return}
    cerr('');$('cSignup').disabled=true;
    load().then(function(){
      return fb.auth.createUserWithEmailAndPassword(A,m,p);
    }).then(function(cred){
      closeGate();if(onDone)onDone(cred.user,p);
    }).catch(function(e){
      $('cSignup').disabled=false;cerr(authMsg(e));
    });
  };
  $('cSkip').onclick=function(){closeGate();if(onDone)onDone(null)};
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
    if(V.salt()&&salt&&V.salt()!==salt){ /* different install salt: keep this device's, update the account */
      return fb.db.setDoc(accRef(A.currentUser.uid),{salt:V.salt()},{merge:true}).then(function(){return V.salt()});
    }
    return salt;
  }).then(function(salt){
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
  return fb.db.getDoc(accRef(A.currentUser.uid)).then(function(snap){
    if(snap.exists()&&snap.data().salt)return snap.data().salt;
    var s=V.salt()||b64u(rnd(16));
    return fb.db.setDoc(accRef(A.currentUser.uid),{salt:s,createdAt:Date.now()},{merge:true}).then(function(){return s});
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
  return fb.db.getDoc(accRef(user.uid)).then(function(snap){
    if(!snap.exists()){
      return fb.db.setDoc(accRef(user.uid),{salt:V.salt(),createdAt:Date.now()}).then(function(){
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
      batch.set(recRef(user.uid,d.id),payload);
    });
    return batch.commit().then(function(){return docs.length});
  });
}

/* pull records newer than what we already have, decrypt, merge, save */
function pullSince(user,since){
  var q=fb.db.query(fb.db.collection(F,'acc/'+user.uid+'/r'),fb.db.where('u','>',since||0),fb.db.orderBy('u'),fb.db.limit(400));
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
  return fb.db.setDoc(devRef(user.uid,devId()),{name:deviceName(),ua:(navigator.userAgent||'').slice(0,120),seen:Date.now()},{merge:true}).catch(function(){});
}
function listDevices(user){
  return fb.db.getDocs(fb.db.collection(F,'acc/'+user.uid+'/dev')).then(function(sn){
    var out=[];sn.forEach(function(d){var x=d.data();out.push({id:d.id,name:x.name||'جهاز',seen:x.seen||0,thisOne:d.id===devId()})});
    out.sort(function(a,b){return (b.seen||0)-(a.seen||0)});return out;
  });
}
function removeDevice(user,id){return fb.db.deleteDoc(devRef(user.uid,id))}

/* ------------------------------------------------------------------ api */
/* ------------------------------------------------- settings card */
function fmt(ts){try{var d=new Date(ts);return d.toLocaleString('ar-EG',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}catch(e){return ''}}
function lastSync(v){try{localStorage.setItem('c1_last_sync',String(v||Date.now()))}catch(e){}}
function lastSyncAt(){try{return +(localStorage.getItem('c1_last_sync')||0)}catch(e){return 0}}

function mountSettings(host,after){
  if(!host)return;
  host.innerHTML='<div class="xs" style="font-weight:800;margin:2px 2px 8px">الحساب والمزامنة</div><div id="cBody" class="xs muted">…</div>';
  var body=host.querySelector('#cBody');
  function status(txt){body.innerHTML='<div class="xs muted">'+txt+'</div>'}
  status('بيتحقق من الحساب…');
  load().then(function(){
    var u=A.currentUser;
    if(!u){
      body.innerHTML='<div class="xs muted" style="line-height:1.8;margin-bottom:8px">مش داخل بحساب. لو دخلت، أي تعديل من أي جهاز هيظهر على الباقي.</div>'+
        '<button class="btn wide" id="cSignin">🔑 تسجيل الدخول للمزامنة</button>';
      body.querySelector('#cSignin').onclick=function(){
        signInScreen(function(user,pw){
          if(!user){status('فضلت على الجهاز ده بس.');return}
          status('بيدخل ويظبط التشفير…');
          afterSignIn(user,pw,after).then(function(r){ if(!r.ok)mountSettings(host,after); });
        });
      };
      return;
    }
    render();
    function render(){
      var s=lastSyncAt();
      body.innerHTML='<div class="xs" style="font-weight:800;margin-bottom:2px">'+u.email+'</div>'+
        '<div class="xs muted" style="margin-bottom:8px">'+(s?'آخر مزامنة: '+fmt(s):'لسه ما زامنش')+'</div>'+
        '<div class="btnrow"><button class="btn primary" id="cNow">🔄 مزامنة الآن</button>'+
        '<button class="btn" id="cDevs">💻 الأجهزة</button></div>'+
        '<div class="btnrow" style="margin-top:8px"><button class="btn" id="cOut">خروج من الحساب</button></div>'+
        '<div id="cDevList"></div>';
      body.querySelector('#cNow').onclick=function(){
        var b=body.querySelector('#cNow');b.disabled=true;b.textContent='بيزامن…';
        CLOUD.sync(A.currentUser).then(function(r){
          b.disabled=false;b.textContent='🔄 مزامنة الآن';
          if(r.ok){lastSync(Date.now());render();if(after)after()}
          else alert('المزامنة مامشيتش: '+(r.err==='permission-denied'?'صلاحيات Firestore لسه مش متظبطة':'مشكلة في الشبكة'));
        });
      };
      body.querySelector('#cDevs').onclick=function(){
        var box=body.querySelector('#cDevList');
        box.innerHTML='<div class="xs muted" style="margin-top:8px">بيجيب الأجهزة…</div>';
        listDevices(A.currentUser).then(function(list){
          box.innerHTML='<div class="hr-tiny"></div>'+list.map(function(d){
            return '<div class="row" style="gap:8px;align-items:center;margin:6px 0"><div class="grow"><div class="xs" style="font-weight:800">'+d.name+(d.thisOne?' (الجهاز ده)':'')+'</div><div class="xs muted">'+(d.seen?'آخر ظهور: '+fmt(d.seen):'')+'</div></div>'+
              (d.thisOne?'':'<button class="btn" data-dev="'+d.id+'" style="padding:7px 10px;font-size:11.5px">إزالة</button>')+'</div>';
          }).join('');
          box.querySelectorAll('[data-dev]').forEach(function(b){
            b.onclick=function(){
              if(!confirm('إزالة الجهاز ده من الحساب؟ بياناته على الجهاز نفسه مش هتتمسح.'))return;
              removeDevice(A.currentUser,b.getAttribute('data-dev')).then(function(){b.parentNode.parentNode.removeChild(b.parentNode)});
            };
          });
        }).catch(function(){box.innerHTML='<div class="xs muted">مش قادر أجيب الأجهزة</div>'});
      };
      body.querySelector('#cOut').onclick=function(){
        CLOUD.signOut().then(function(){status('خرجت من الحساب. البيانات على الجهاز زي ما هي.');mountSettings(host,after)});
      };
    }
    function boot(user,after){
      CLOUD.start(user).then(function(r){
        if(!r.ok&&r.why==='salt'){alert('الجهاز ده متشفر بكلمة سر مختلفة عن الحساب. افتحه بكلمة سر الحساب عشان يزامن.');return}
        lastSync(Date.now());
        render();
        if(after)after();
      }).catch(function(){status('الدخول تم، بس المزامنة وقعت — جرّب «مزامنة الآن».');render()});
    }
  }).catch(function(){status('مش قادر أوصل لخدمة الحساب — اتأكد من النت')});
}

/* called with the password just typed at sign-in: it becomes the data key */
function afterSignIn(user,pw,after){
  return unify(pw).then(function(r){
    if(!r.ok){
      alert(r.why==='old'?'باسورد البيانات القديم غلط — البيانات زي ما هي، جرّب تاني.'
                          :'مش قادر أفتح البيانات بالباسورد ده.');
      return {ok:false,why:r.why};
    }
    if(!V.isOpen())V.start();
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

var CLOUD={
  cfg:CFG,
  afterSignIn:afterSignIn,
  updatePassword:updatePassword,
  mountSettings:mountSettings,
  lastSyncAt:lastSyncAt,
  attach:function(vault){V=vault},
  load:load,
  currentUser:function(){return A?A.currentUser:null},
  signIn:function(cb){load().then(function(){signInScreen(cb)}).catch(function(){cb&&cb(null)})},
  signOut:function(){return load().then(function(){return fb.auth.signOut()})},
  start:function(user){
    if(unsub){unsub();unsub=null}
    touchDevice(user);
    return ensureAccount(user).then(function(a){
      var mine=V.salt();
      if(a.salt&&a.salt!==mine)return {ok:false,why:'salt'};
      if(!a.salt)return fb.db.setDoc(accRef(user.uid),{salt:mine},{merge:true}).then(function(){return {ok:true}});
      return {ok:true};
    }).then(function(r){
      if(!r.ok)return r;
      return pushAll(user).then(function(n){
        return pullSince(user,0).then(function(p){
          lastPull=p.last;
          if(p.count)V.save();
          return {ok:true,pushed:n,pulled:p.count};
        });
      });
    });
  },
  sync:function(user){
    if(syncing||!user)return Promise.resolve({ok:false});
    syncing=true;
    return pushAll(user).then(function(n){
      return pullSince(user,lastPull).then(function(p){
        lastPull=p.last;syncing=false;
        if(p.count)V.save();
        return {ok:true,pushed:n,pulled:p.count};
      });
    }).catch(function(e){syncing=false;return {ok:false,err:(e&&e.code)||'err'}});
  },
  accountSalt:function(){
    return load().then(function(){
      var u=A.currentUser;if(!u)return null;
      return fb.db.getDoc(accRef(u.uid)).then(function(snap){
        return snap.exists()?(snap.data().salt||null):null;
      });
    });
  },
  devices:listDevices,
  removeDevice:removeDevice,
  deviceName:deviceName
};
root.CLOUD=CLOUD;
})(typeof window!=='undefined'?window:this);
