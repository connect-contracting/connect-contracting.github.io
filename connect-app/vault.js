/* Connect One - encrypted store (PBKDF2 + AES-GCM) and the password gate.
   Loaded before the app. The app never touches localStorage directly: it reads and
   writes through VAULT.get/set/del, which work on an in-memory map that is encrypted
   into one envelope (connect_ops_enc) on every change. */
(function(){
'use strict';
var ENCKEY='connect_ops_enc', IDB='connect_one', IDBSTORE='keys', IDBID='dek', LASTMARK='connect_ops_last';
var ITER=250000, IDLE_MS=30*60*1000;
var mem={}, key=null, writing=false, dirty=false, started=false;

/* ---------------------------------------------------------------- helpers */
function b64(buf){var a=new Uint8Array(buf),s='';for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s)}
function unb64(s){var r=atob(s),a=new Uint8Array(r.length);for(var i=0;i<r.length;i++)a[i]=r.charCodeAt(i);return a}
function rnd(n){var a=new Uint8Array(n);crypto.getRandomValues(a);return a}
function enc(t){return new TextEncoder().encode(t)}
function dec(b){return new TextDecoder().decode(b)}
function rawGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
function rawSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function rawDel(k){try{localStorage.removeItem(k)}catch(e){}}
function allKeys(){var o=[];try{for(var i=0;i<localStorage.length;i++)o.push(localStorage.key(i))}catch(e){}return o}

function deriveKey(pass,salt){
  return crypto.subtle.importKey('raw',enc(pass),{name:'PBKDF2'},false,['deriveKey'])
    .then(function(base){
      return crypto.subtle.deriveKey({name:'PBKDF2',salt:salt,iterations:ITER,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    });
}
function encryptStr(k,text){
  var iv=rnd(12);
  return crypto.subtle.encrypt({name:'AES-GCM',iv:iv},k,enc(text)).then(function(ct){
    return {iv:b64(iv),ct:b64(ct)};
  });
}
function decryptStr(k,iv,ct){
  return crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv)},k,unb64(ct)).then(dec);
}

/* --------------------------------------------------------------- idb key */
function idbOpen(){
  return new Promise(function(res,rej){
    var r=indexedDB.open(IDB,1);
    r.onupgradeneeded=function(){r.result.createObjectStore(IDBSTORE)};
    r.onsuccess=function(){res(r.result)};
    r.onerror=function(){rej(r.error)};
  });
}
function idbPut(k){
  return idbOpen().then(function(db){
    return new Promise(function(res,rej){
      var tx=db.transaction(IDBSTORE,'readwrite');
      tx.objectStore(IDBSTORE).put(k,IDBID);
      tx.oncomplete=function(){res(true)};tx.onerror=function(){rej(tx.error)};
    });
  }).catch(function(){});
}
function idbGet(){
  return idbOpen().then(function(db){
    return new Promise(function(res,rej){
      var tx=db.transaction(IDBSTORE,'readonly'),q=tx.objectStore(IDBSTORE).get(IDBID);
      q.onsuccess=function(){res(q.result||null)};q.onerror=function(){rej(q.error)};
    });
  }).catch(function(){return null});
}
function idbDel(){
  return idbOpen().then(function(db){
    return new Promise(function(res){
      var tx=db.transaction(IDBSTORE,'readwrite');tx.objectStore(IDBSTORE).delete(IDBID);
      tx.oncomplete=function(){res(true)};tx.onerror=function(){res(false)};
    });
  }).catch(function(){});
}

/* --------------------------------------------------------- envelope io */
function readEnv(){try{var raw=rawGet(ENCKEY);return raw?JSON.parse(raw):null}catch(e){return null}}
function writeEnv(){
  if(!key)return Promise.resolve(false);
  var payload=JSON.stringify(mem);
  var salt=curSalt;
  return encryptStr(key,payload).then(function(e){
    rawSet(ENCKEY,JSON.stringify({v:2,iter:ITER,salt:salt,iv:e.iv,ct:e.ct}));
    try{localStorage.setItem(LASTMARK,String(Date.now()))}catch(x){}
    return true;
  });
}
var curSalt='';
function flush(){
  if(!dirty||!key)return;
  dirty=false;writing=true;
  writeEnv().then(function(){writing=false;if(dirty)flush()}).catch(function(){writing=false});
}
function touch(){
  try{localStorage.setItem(LASTMARK,String(Date.now()))}catch(e){}
}

/* ------------------------------------------------------------- the api */
window.VAULT={
  /* --- hooks used by the account/sync layer (cloud.js) --- */
  salt:function(){return curSalt},
  state:function(){
    var raw=mem['connect_ops_v1'];
    return raw?JSON.parse(raw):{};
  },
  save:function(){
    /* rewrite the app store after a merge: the app re-reads it on next render */
    dirty=true;flush();
    try{if(window.__APP_RELOAD__)window.__APP_RELOAD__()}catch(e){}
  },
  encryptMany:function(list){
    if(!key)return Promise.reject(new Error('locked'));
    return Promise.all(list.map(function(o){return encryptStr(key,JSON.stringify(o)).then(function(e){return e.iv+'|'+e.ct})}));
  },
  decryptMany:function(list){
    if(!key)return Promise.reject(new Error('locked'));
    return Promise.all(list.map(function(c){
      var p=String(c||'').split('|');
      return decryptStr(key,p[0],p[1]).then(function(t){return JSON.parse(t)});
    }));
  },
  merge:function(remote){
    var M=window.SYNCMERGE;
    if(!M)return false;
    var local={state:window.VAULT.state(),del:(window.VAULT.state().__del||{})};
    var out=M.mergeSnapshots(local,remote);
    out.state.__del=out.del||local.del||{};
    mem['connect_ops_v1']=JSON.stringify(out.state);
    dirty=true;
    return true;
  },
  get:function(k){return Object.prototype.hasOwnProperty.call(mem,k)?mem[k]:null},
  set:function(k,v){mem[k]=String(v);dirty=true;clearTimeout(window.__vq);window.__vq=setTimeout(flush,120)},
  del:function(k){delete mem[k];dirty=true;clearTimeout(window.__vq);window.__vq=setTimeout(flush,120)},
  flush:flush,
  encMeta:function(){var e=readEnv();return e?{v:e.v,iter:e.iter}:null},
  hasStore:function(){return !!readEnv()},
  backupFile:function(){
    var e=readEnv();
    if(!e)return null;
    return {app:'connect-one',kind:'enc-backup',at:new Date().toISOString(),envelope:e};
  }
};

/* --------------------------------------------------------------- the UI */
var S={}; /* ui state */
var _acctSalt=null;   /* salt of the account, when this device joins an existing one */
function css(){
  if(document.getElementById('vcss'))return;
  var st=document.createElement('style');st.id='vcss';
  st.textContent=
   '#vgate{position:fixed;inset:0;z-index:99999;background:#f7f4ef;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:8vh 16px 30px;direction:rtl;font-family:inherit}'+
   '#vgate .vg-card{background:#fff;border:1px solid #e7e0d6;border-radius:18px;box-shadow:0 18px 40px -26px rgba(13,28,46,.45);max-width:400px;width:100%;padding:24px 20px;text-align:center}'+
   '#vgate .vg-logo{width:64px;height:64px;border-radius:18px;background:#fff;padding:6px;box-shadow:0 6px 18px -8px rgba(13,28,46,.4)}'+
   '#vgate h1{font-size:18px;font-weight:800;margin:10px 0 2px;color:#0d1c2e}'+
   '#vgate .vg-sub{font-size:12px;color:#8a8f98;margin-bottom:16px}'+
   '#vgate .vg-lab{font-size:12.5px;color:#5b6470;font-weight:700;text-align:right;margin:10px 2px 6px}'+
   '#vgate input{width:100%;box-sizing:border-box;border:1px solid #ded7cc;border-radius:12px;padding:13px 14px;font-size:16px;font-family:inherit;background:#fbf9f6;text-align:center}'+
   '#vgate input:focus{outline:none;border-color:#0d1c2e}'+
   '#vgate .vg-btn{width:100%;box-sizing:border-box;border:0;border-radius:13px;padding:14px;font-size:15px;font-weight:800;font-family:inherit;background:#0d1c2e;color:#fff;margin-top:12px}'+
   '#vgate .vg-btn.ghost{background:#fff;color:#0d1c2e;border:1px solid #ded7cc;margin-top:8px}'+
   '#vgate .vg-err{color:#a3281f;font-size:12.5px;font-weight:700;min-height:18px;margin:8px 0 0}'+
   '#vgate .vg-warn{background:#fdf3f1;border:1px solid #efd3cf;color:#8c2f26;border-radius:12px;padding:11px 12px;font-size:12.5px;line-height:1.85;text-align:right;margin:6px 0 4px}'+
   '#vgate .vg-note{font-size:11.5px;color:#8a8f98;line-height:1.8;margin-top:10px}'+
   '#vgate .vg-foot{font-size:11.5px;color:#8a8f98;margin-top:14px}';
  document.head.appendChild(st);
}
function gate(html){
  css();
  var g=document.getElementById('vgate');
  if(!g){g=document.createElement('div');g.id='vgate';document.body.appendChild(g)}
  g.innerHTML='<div class="vg-card"><img class="vg-logo" src="https://www.connect-cont.com/logo-icon-180.png" alt=""><h1>كونكت ون</h1><div class="vg-sub">Consider it done</div>'+html+'</div>';
  return g;
}
function closeGate(){var g=document.getElementById('vgate');if(g)g.parentNode.removeChild(g)}
function $(id){return document.getElementById(id)}
function err(msg){var e=$('vgErr');if(e)e.textContent=msg}

/* ---------------------------------------------------------------- start */
function startApp(){
  if(started)return;
  started=true;
  try{localStorage.removeItem('c1_locked')}catch(e){}
  closeGate();
  touch();
  if(typeof window.__APP_MAIN__==='function')window.__APP_MAIN__();
  setInterval(function(){
    try{
      if(!key)return;
      var last=+(rawGet(LASTMARK)||0);
      if(last&&Date.now()-last>IDLE_MS)lockNow();
    }catch(e){}
  },30000);
  ['click','keydown','touchstart'].forEach(function(ev){
    document.addEventListener(ev,function(){if(key)touch()},{passive:true});
  });
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='hidden')flush()});
  window.addEventListener('pagehide',flush);
}
function lockNow(){
  flush();
  /* with a fingerprint enrolled the device key stays (the OS guards it), so the
     fingerprint can open the app again; without one the password is required */
  if(!bioCred())idbDel();
  try{localStorage.setItem('c1_locked','1')}catch(e){}
  /* reload instead of re-entering the app: the page starts clean, nothing of the
     data stays in memory and no click handler is registered twice */
  location.reload();
}

/* -------------------------------------------------------------- screens */
function showSetPass(mode,plain){
  var warn='<div class="vg-warn">كلمة السر دي هي المفتاح الوحيد للبيانات. لو نسيتها، البيانات مش هتفتح تاني ومفيش استرجاع من غيرها. احفظها في مكان آمن، ونزّل نسخة احتياطية بعد ما تخلص.</div>';
  gate('<input id="vgU2" type="text" autocomplete="username" value="ayman" readonly style="display:none">'+
    '<div class="vg-lab">كلمة السر (٨ حروف على الأقل)</div>'+
    '<input id="vgP1" type="password" autocomplete="new-password" placeholder="••••••••">'+
    '<div class="vg-lab">تأكيد كلمة السر</div>'+
    '<input id="vgP2" type="password" autocomplete="new-password" placeholder="••••••••">'+
    warn+
    '<div class="vg-err" id="vgErr"></div>'+
    '<button class="vg-btn" id="vgGo">'+(mode==='migrate'?'شفّر البيانات وافتح':'حفظ وافتح التطبيق')+'</button>'+
    (mode==='new'&&window.CLOUD?'<button class="vg-btn ghost" id="vgAcc">👤 عندي حساب — ادخل بيه الأول</button>':'')+
    '<div class="vg-note">التشفير بيحصل على جهازك: PBKDF2-SHA256 بعدد ٢٥٠ ألف تكرار، ومفتاح AES-256-GCM. كلمة السر مش بتتبعت لأي مكان.</div>');
  $('vgP1').focus();
  if($('vgAcc'))$('vgAcc').onclick=function(){
    err('');
    window.CLOUD.signIn(function(user){
      if(!user)return;
      window.CLOUD.accountSalt().then(function(salt){
        if(!salt){err('الحساب ده لسه ما اتظبطش على جهاز تاني — كمّل بكلمة سر جديدة');return}
        _acctSalt=salt;
        err('');
        var n=$('vgNote');if(n)n.textContent='الحساب موجود. اكتب كلمة سر التشفير بتاعة الحساب — هي نفسها اللي بتفتح بياناتك على الأجهزة التانية.';
        $('vgP1').focus();
      });
    });
  };
  $('vgGo').onclick=function(){
    var p1=$('vgP1').value||'',p2=$('vgP2').value||'';
    if(p1.length<8){err('كلمة السر لازم ٨ حروف على الأقل');return}
    if(p1!==p2){err('الكلمتين مش زي بعض');return}
    err('');
    $('vgGo').disabled=true;$('vgGo').textContent='بيشفّر…';
    var salt=_acctSalt?unb64(_acctSalt):rnd(16);
    curSalt=_acctSalt||b64(salt);
    deriveKey(p1,salt).then(function(k){
      key=k;
      if(mode==='migrate'){
        mem={};
        plain.forEach(function(p){mem[p.k]=p.v});
      }
      return writeEnv().then(function(){
        /* round-trip check before anything else happens */
        var env=readEnv();
        return decryptStr(k,env.iv,env.ct).then(function(txt){
          var back=JSON.parse(txt);
          var ok=JSON.stringify(back)===JSON.stringify(mem);
          if(!ok)throw new Error('roundtrip');
          return idbPut(k).then(function(){
            if(mode==='migrate')showBackupStep(plain);
            else startApp();
          });
        });
      });
    }).catch(function(e){
      $('vgGo').disabled=false;$('vgGo').textContent='حفظ وافتح التطبيق';
      err(e&&e.message==='roundtrip'?'حصلت مشكلة في التحقق من التشفير — البيانات لسه زي ما هي، جرّب تاني':'مش قادر أشفّر على المتصفح ده');
    });
  };
}
function showBackupStep(plain){
  gate('<div class="vg-warn">البيانات اتشفرت واتأكدنا إنها بتتقرأ زي ما هي. قبل ما نمسح النسخة القديمة غير المشفرة، نزّل نسخة احتياطية مشفرة وخليها معاك.</div>'+
    '<button class="vg-btn" id="vgDl">⬇️ نزّل النسخة الاحتياطية وكمّل</button>'+
    '<div class="vg-err" id="vgErr"></div>'+
    '<div class="vg-note">الملف ده بيفتح بنفس كلمة السر. لو مسحت النسخة القديمة من غير ما تنزّله، ومفيش عندك نسخة تانية، مش هيكون فيه طريق رجوع.</div>');
  $('vgDl').onclick=function(){
    try{
      var f=window.VAULT.backupFile();
      var blob=new Blob([JSON.stringify(f)],{type:'application/json'});
      var a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='connect-one-backup-'+new Date().toISOString().slice(0,10)+'.json';
      document.body.appendChild(a);a.click();
      setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);
    }catch(e){}
    plain.forEach(function(p){rawDel(p.k)});
    rawDel('connect_ops_unlocked');rawDel('connect_ops_device');
    startApp();
  };
}
/* ------------------------------------------------------- fingerprint */
var BIOCRED='c1_bio_cred';
function b64url(buf){return b64(buf).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function unb64url(s){s=String(s).replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return unb64(s)}
function bioCred(){try{var v=rawGet(BIOCRED);return v?unb64url(v):null}catch(e){return null}}
function bioPlatform(){
  if(!(window.PublicKeyCredential&&navigator.credentials&&navigator.credentials.create&&window.isSecureContext))return Promise.resolve(false);
  try{
    if(PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable)
      return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function(){return false});
    return Promise.resolve(true);
  }catch(e){return Promise.resolve(false)}
}
function bioRegister(){
  return bioPlatform().then(function(ok){
    if(!ok)return {ok:false,why:'noplat'};
    return navigator.credentials.create({publicKey:{
      challenge:rnd(32),
      rp:{id:location.hostname,name:'كونكت ون'},
      user:{id:rnd(16),name:'ayman',displayName:'أيمن'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',requireResidentKey:false},
      timeout:60000,attestation:'none'
    }}).then(function(c){
      rawSet(BIOCRED,b64url(new Uint8Array(c.rawId)));
      return {ok:true};
    }).catch(function(e){return {ok:false,why:(e&&e.name)||'err'}});
  });
}
function bioAssert(){
  var id=bioCred();
  if(!id)return Promise.reject(new Error('nocred'));
  return navigator.credentials.get({publicKey:{
    challenge:rnd(32),allowCredentials:[{id:id,type:'public-key'}],userVerification:'required',timeout:60000
  }});
}
function openWithStoredKey(){
  var env=readEnv();
  return idbGet().then(function(k){
    if(!k)throw new Error('nokey');
    return decryptStr(k,env.iv,env.ct).then(function(txt){
      mem=JSON.parse(txt);key=k;curSalt=env.salt;startApp();
    });
  });
}
function bioUnlockUI(){
  err('');
  var b=$('vgBio');if(b){b.disabled=true;b.textContent='بيتحقق…'}
  bioAssert().then(function(a){
    if(!a)throw new Error('noassert');
    return openWithStoredKey();
  }).catch(function(e){
    if(b){b.disabled=false;b.textContent='🖐️ افتح بالبصمة'}
    if(e&&e.name==='NotAllowedError')return;   /* he cancelled — stay quiet */
    err('البصمة مامشيتش — استخدم كلمة السر');
  });
}

function showUnlock(){
  gate('<input id="vgU" type="text" autocomplete="username" value="ayman" readonly style="display:none">'+
    '<button class="vg-btn" id="vgBio" style="display:none">🖐️ افتح بالبصمة</button>'+
    '<div class="vg-lab">كلمة السر</div>'+
    '<input id="vgP" type="password" autocomplete="current-password" placeholder="••••••••">'+
    '<div class="vg-err" id="vgErr"></div>'+
    '<button class="vg-btn" id="vgGo">افتح بكلمة السر</button>'+
    '<button class="vg-btn ghost" id="vgRestore">⬆️ استرجاع نسخة احتياطية</button>'+
    '<div class="vg-note">البصمة بتفتح المفتاح المحفوظ على الجهاز ده، وهي مش المفتاح نفسه. لو الجهاز اتغيّر أو اتمسحت بياناته، كلمة السر هي اللي تفتح. ونسيت كلمة السر؟ مفيش طريق تاني للبيانات.</div>');
  var i=$('vgP');i.focus();
  if(bioCred()){
    bioPlatform().then(function(ok){
      if(!ok)return;
      var b=$('vgBio');if(!b)return;
      b.style.display='';
      b.onclick=bioUnlockUI;
    });
  }
  function go(){
    var p=i.value||'';
    if(!p){err('اكتب كلمة السر');return}
    err('');$('vgGo').disabled=true;$('vgGo').textContent='بيفتح…';
    var env=readEnv();
    deriveKey(p,unb64(env.salt)).then(function(k){
      return decryptStr(k,env.iv,env.ct).then(function(txt){
        mem=JSON.parse(txt);key=k;curSalt=env.salt;
        return idbPut(k).then(function(){startApp()});
      });
    }).catch(function(){
      $('vgGo').disabled=false;$('vgGo').textContent='افتح بكلمة السر';
      err('كلمة السر غلط');
      i.value='';i.focus();
    });
  }
  $('vgGo').onclick=go;
  i.addEventListener('keydown',function(e){if(e.key==='Enter')go()});
  $('vgRestore').onclick=restoreFlow;
}

/* ------------------------------------------------------- restore a file */
function restoreFlow(){
  var inp=document.createElement('input');
  inp.type='file';inp.accept='application/json,.json';
  inp.onchange=function(){
    var f=inp.files&&inp.files[0];if(!f)return;
    var rd=new FileReader();
    rd.onload=function(){
      var obj=null;
      try{obj=JSON.parse(rd.result)}catch(e){}
      if(!obj||!obj.envelope){alert('الملف مش نسخة احتياطية صالحة');return}
      var p=prompt('كلمة السر اللي اتعملت بيها النسخة دي');
      if(!p)return;
      var env=obj.envelope;
      deriveKey(p,unb64(env.salt)).then(function(k){
        return decryptStr(k,env.iv,env.ct).then(function(txt){
          var back=JSON.parse(txt);
          var restored=back&&back.connect_ops_v1?JSON.parse(back.connect_ops_v1):null;
          if(!restored||!restored.staff)throw new Error('bad');
          /* merge into whatever is here now, keyed by each record's own id:
             restoring the same file twice adds nothing */
          var cur=mem['connect_ops_v1']?JSON.parse(mem['connect_ops_v1']):{};
          var M=window.SYNCMERGE;
          if(M){
            var out=M.mergeSnapshots({state:cur,del:cur.__del||{}},{state:restored,del:restored.__del||{}});
            out.state.__del=out.del||{};
            mem['connect_ops_v1']=JSON.stringify(out.state);
          }else{
            mem['connect_ops_v1']=JSON.stringify(restored);
          }
          dirty=true;
          return writeEnv().then(function(){
            alert('تم الاسترجاع. البيانات القديمة اللي على الجهاز اتدمجت مع النسخة، مش اتمسحت.');
            if(window.CLOUD&&window.CLOUD.currentUser&&window.CLOUD.currentUser()){
              try{window.CLOUD.sync(window.CLOUD.currentUser()).catch(function(){})}catch(e){}
            }
            location.reload();
          });
        });
      }).catch(function(){alert('كلمة السر غلط أو الملف تالف')});
    };
    rd.readAsText(f);
  };
  inp.click();
}

/* ----------------------------------------------------- settings section */
window.VAULT.mountSettings=function(host){
  if(!host)return;
  host.innerHTML=
    '<div class="hr-tiny"></div>'+
    '<div class="xs" style="font-weight:800;margin:2px 2px 8px">التشفير</div>'+
    '<div class="btnrow"><button class="btn" id="vgLock">🔒 اقفل</button>'+
    '<button class="btn" id="vgChange">🔑 تغيير كلمة السر</button></div>'+
    '<div class="btnrow" style="margin-top:8px"><button class="btn" id="vgBackup">⬇️ نسخة مشفرة</button>'+
    '<button class="btn" id="vgRestore2">⬆️ استرجاع</button></div>'+
    '<div id="vgBioRow"></div>'+
    '<div class="xs muted" style="margin-top:8px;line-height:1.8">البيانات متشفرة على الجهاز بمفتاح من كلمة سرك. القفل بعد ٣٠ دقيقة بدون استخدام بيسألك كلمة السر تاني.</div>';
  host.querySelector('#vgLock').onclick=function(){lockNow()};
  host.querySelector('#vgChange').onclick=changeFlow;
  host.querySelector('#vgBackup').onclick=function(){
    try{
      var f=window.VAULT.backupFile();
      var blob=new Blob([JSON.stringify(f)],{type:'application/json'});
      var a=document.createElement('a');a.href=URL.createObjectURL(blob);
      a.download='connect-one-backup-'+new Date().toISOString().slice(0,10)+'.json';
      document.body.appendChild(a);a.click();
      setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);
    }catch(e){}
  };
  host.querySelector('#vgRestore2').onclick=restoreFlow;
  var row=host.querySelector('#vgBioRow');
  function drawBio(){
    bioPlatform().then(function(ok){
      if(!ok){row.innerHTML='<div class="xs muted" style="margin-top:8px">البصمة مش متاحة على المتصفح أو الجهاز ده — كلمة السر هي الطريقة.</div>';return}
      var has=!!bioCred();
      row.innerHTML='<div class="btnrow" style="margin-top:8px">'+(has
          ?'<button class="btn" id="vgBioOff">🖐️ إلغاء فتح البصمة</button><button class="btn" id="vgBioOn">🖐️ تسجيل البصمة من جديد</button>'
          :'<button class="btn" id="vgBioOn">🖐️ تشغيل فتح البصمة</button>')+'</div>'+
        '<div class="xs muted" style="margin-top:6px;line-height:1.8">البصمة بتفتح المفتاح المحفوظ على الجهاز ده بس، ومش المفتاح نفسه.</div>';
      var on=row.querySelector('#vgBioOn'),off=row.querySelector('#vgBioOff');
      if(on)on.onclick=function(){
        on.disabled=true;
        bioRegister().then(function(r){
          if(r.ok){alert('تم تشغيل فتح البصمة على الجهاز ده');drawBio();return}
          on.disabled=false;
          if(r.why==='NotAllowedError')return;
          if(r.why==='noplat')alert('الجهاز ده ماعندوش بصمة متاحة للمتصفح');
          else alert('البصمة ماتسجلتش — جرّب تاني');
        });
      };
      if(off)off.onclick=function(){rawDel(BIOCRED);alert('اتلغى فتح البصمة. كلمة السر زي ما هي.');drawBio();};
    });
  }
  drawBio();
};
function changeFlow(){
  var oldP=prompt('كلمة السر الحالية');if(!oldP)return;
  var newP=prompt('كلمة السر الجديدة (٨ حروف على الأقل)');if(!newP)return;
  if(newP.length<8){alert('كلمة السر لازم ٨ حروف على الأقل');return}
  if(newP!==prompt('تأكيد كلمة السر الجديدة')){alert('الكلمتين مش زي بعض');return}
  var env=readEnv();
  deriveKey(oldP,unb64(env.salt)).then(function(k){
    return decryptStr(k,env.iv,env.ct).then(function(txt){
      var data=JSON.parse(txt);
      /* keep the same salt: with an account, every device derives from the same
         salt, so a new password still opens the same data everywhere */
      var s64=curSalt||b64(rnd(16));
      return deriveKey(newP,unb64(s64)).then(function(k2){
        var plain=JSON.stringify(data);
        return encryptStr(k2,plain).then(function(e){
          /* read it back with the new key before anything is replaced */
          return decryptStr(k2,e.iv,e.ct).then(function(back){
            if(back!==plain)throw new Error('readback');
            rawSet(ENCKEY,JSON.stringify({v:2,iter:ITER,salt:s64,iv:e.iv,ct:e.ct}));
            key=k2;curSalt=s64;mem=data;
            return idbPut(k2).then(function(){alert('تم تغيير كلمة السر. النسخ الاحتياطية القديمة بتفتح بكلمة السر القديمة.')});
          });
        });
      });
    });
  }).catch(function(){alert('كلمة السر الحالية غلط')});
}

/* ----------------------------------------------------------------- boot */
function plaintextSnapshot(){
  var out=[];
  allKeys().forEach(function(k){
    if(!k||k===ENCKEY||k===LASTMARK)return;
    if(k.indexOf('connect_')!==0)return;
    var v=rawGet(k);
    if(v!==null)out.push({k:k,v:v});
  });
  return out;
}
function boot(){
  if(!window.crypto||!crypto.subtle){
    document.body.innerHTML='<div style="padding:40px 20px;text-align:center;font-family:sans-serif;direction:rtl;line-height:2">التطبيق محتاج يفتح من لينك https عشان التشفير يشتغل.<br>افتحه من connect-cont.com/connect-app/</div>';
    return;
  }
  var env=readEnv();
  if(env){
    var last=+(rawGet(LASTMARK)||0);
    var wasLocked=rawGet('c1_locked')==='1';
    idbGet().then(function(k){
      if(k&&!wasLocked&&last&&Date.now()-last<IDLE_MS&&!bioCred()){
        return decryptStr(k,env.iv,env.ct).then(function(txt){
          mem=JSON.parse(txt);key=k;curSalt=env.salt;startApp();
        }).catch(function(){return idbDel().then(showUnlock)});
      }
      showUnlock();
    });
    return;
  }
  var plain=plaintextSnapshot();
  var hasData=plain.some(function(p){return p.k==='connect_ops_v1'});
  showSetPass(hasData?'migrate':'new',plain);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
