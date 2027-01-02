/* Connect One - sync merge core (no network here; pure functions).
   Records carry a stable id and a per-record stamp `u` (ms). Deletions travel as
   tombstones in `del` = {collection: {id: u}}. Newest stamp wins per record, and a
   tombstone newer than the record removes it. Whole-store overwrite never happens. */
(function(root){
'use strict';

var COLLECTIONS=['workdays','maintenance','expenses','deposits','staff','accounts','cars'];

function stamp(rec){
  var u=+((rec&&rec.u)||0);
  if(u)return u;
  return +((rec&&(rec.updatedAt||rec.createdAt))||0);
}
function byId(list){
  var m={};
  (list||[]).forEach(function(r){if(r&&r.id)m[r.id]=r});
  return m;
}
function mergeList(a,b,del,col){
  var A=byId(a),B=byId(b),out=[],ids={},k;
  for(k in A)ids[k]=1;
  for(k in B)ids[k]=1;
  for(k in ids){
    var ra=A[k],rb=B[k];
    var pick;
    if(ra&&rb){
      pick=stamp(rb)>stamp(ra)?rb:ra;
      /* A bank balance of zero is "not set yet", not a fact. A device that still
         held the default zeros could push them with a fresh stamp and wipe a real
         balance. A deliberate zero carries zeroed:true from the balance sheet. */
      if(col==='accounts'){
        var lose=(pick===ra)?rb:ra;
        if(!(+pick.balance>0)&&!(pick.zeroed===true)&&+lose.balance>0){
          var fixed={},fk;
          for(fk in pick)fixed[fk]=pick[fk];
          fixed.balance=+lose.balance;
          fixed.updatedAt=lose.updatedAt||pick.updatedAt;
          fixed.u=Math.max(stamp(pick),stamp(lose))+1;
          pick=fixed;
        }
      }
    }
    else pick=ra||rb;
    var d=+(del&&del[k]||0);
    if(d&&d>=stamp(pick))continue;   /* deleted on some device after the last edit */
    out.push(pick);
  }
  return out;
}
function mergeDel(a,b){
  var out={},k;
  a=a||{};b=b||{};
  for(k in a)out[k]=+a[k]||0;
  for(k in b)out[k]=Math.max(+out[k]||0,+b[k]||0);
  return out;
}
/* objects edited as a whole (settings, bonuses, salaryOverrides): newest side wins */
function mergeObj(a,b){
  a=a||{};b=b||{};
  return (+stamp(b)>+stamp(a))?b:a;
}
/* merge two snapshots: {state:{...}, del:{collection:{id:u}}} */
function mergeSnapshots(local,remote){
  local=local||{};remote=remote||{};
  var ls=local.state||{},rs=remote.state||{};
  var ld=local.del||{},rd=remote.del||{};
  var del={},out={},k;
  COLLECTIONS.forEach(function(c){
    del[c]=mergeDel(ld[c],rd[c]);
    out[c]=mergeList(ls[c],rs[c],del[c],c);
  });
  /* One plan day is (date, team, staff, kind). The same day could arrive under
     two different record ids (two devices, or an import that did not look before
     it added), and then the plan showed the day twice or three times. Collapse
     any such group to the newest copy and tombstone the rest, so the copies die
     on the server too instead of coming back on the next pull. */
  var seenKey={},keepDays=[],dropDays=[];
  (out.workdays||[]).forEach(function(r){
    if(!r||!r.date||!r.staffId){keepDays.push(r);return}
    var k=r.date+'|'+(r.team||1)+'|'+r.staffId+'|'+(r.kind||'work');
    if(!seenKey[k]){seenKey[k]=r;keepDays.push(r);return}
    var a=seenKey[k];
    var win=stamp(r)>stamp(a)?r:a, lose=(win===r)?a:r;
    keepDays[keepDays.indexOf(lose)]=win;seenKey[k]=win;dropDays.push(lose);
  });
  if(dropDays.length){
    var nowMs=Date.now();
    del.workdays=del.workdays||{};
    dropDays.forEach(function(r){if(r&&r.id)del.workdays[r.id]=Math.max(+del.workdays[r.id]||0,nowMs)});
    out.workdays=keepDays;
  }
  out.settings=mergeObj(ls.settings,rs.settings);
  out.bonuses=mergeObj(ls.bonuses,rs.bonuses);
  out.salaryOverrides=mergeObj(ls.salaryOverrides,rs.salaryOverrides);
  out.version=Math.max(+ls.version||0,+rs.version||0);
  out.createdAt=Math.min(+ls.createdAt||Date.now(),+rs.createdAt||Date.now());
  out.updatedAt=Math.max(+ls.updatedAt||0,+rs.updatedAt||0);
  out.trash=(ls.trash||[]).concat(rs.trash||[]);
  /* Keys the app keeps outside the synced collections (safety records, one-time
     flags, backup stamps) are not part of the merge protocol. A merge used to drop
     them, so after every pull the device lost its safety dates and its already-seeded
     flags and then re-seeded them: the safety card flipped between two counts on
     load. Carry those keys through untouched. */
  Object.keys(rs).forEach(function(k){ if(!(k in out)) out[k]=rs[k]; });
  Object.keys(ls).forEach(function(k){ if(!(k in out)) out[k]=ls[k]; });
  return {state:out,del:del};
}
/* stamp a record before it is written locally */
function touch(rec){
  if(!rec)return rec;
  rec.u=Date.now();
  return rec;
}
/* tombstone for a deleted record */
function tombstone(del,col,id){
  del=del||{};
  del[col]=del[col]||{};
  del[col][id]=Date.now();
  return del;
}


/* stamp every record that changed since the last save, and turn new trash entries
   into tombstones. One call from save() covers every edit path in the app. */
function sigOf(rec){
  var c={},k;
  for(k in rec){if(k==='u')continue;c[k]=rec[k]}
  return JSON.stringify(c);
}
function stampState(state,now){
  now=now||Date.now();
  var sh=state.__shadow||{},del=state.__del||{},changed=[];
  COLLECTIONS.forEach(function(c){
    (state[c]||[]).forEach(function(r){
      if(!r||!r.id)return;
      var key=c+'|'+r.id,sig=sigOf(r);
      if(sh[key]!==sig){r.u=now;sh[key]=sigOf(r);changed.push({col:c,id:r.id})}
    });
  });
  (state.trash||[]).forEach(function(t){
    if(!t||!t.id)return;
    var col=t.type==='workday'?'workdays':(t.type==='expense'?'expenses':(t.type==='maintenance'?'maintenance':(t.type==='deposit'?'deposits':null)));
    if(!col)return;
    del[col]=del[col]||{};
    if(!del[col][t.id])del[col][t.id]=now;
  });
  state.__shadow=sh;state.__del=del;
  return changed;
}

var API={mergeSnapshots:mergeSnapshots,stampState:stampState,touch:touch,tombstone:tombstone,stamp:stamp,COLLECTIONS:COLLECTIONS};
if(typeof module!=='undefined'&&module.exports)module.exports=API;
else root.SYNCMERGE=API;
})(typeof window!=='undefined'?window:this);
