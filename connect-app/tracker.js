/* Connect One — tracker bridge.
   The tracker (connect-tracker) is its own Firebase project, so its editing side
   asks for its own password. This file lets the app open it already signed in:
   it keeps a tracker session in this browser and hands it to the tracker through
   the key the tracker itself reads (ct_auth_v1), same origin, same tab storage.

   It stays inert until a tracker session exists: with nothing stored, ensure()
   resolves false and the tracker keeps its own sign-in page, exactly as before. */
(function (root) {
'use strict';

var CFG = {
  apiKey: 'AIzaSyC2vz2u5OYEAJgJQ4dLaPA7Ii0UAOuw7Bo',
  db: 'https://connect-tracker-1e26e-default-rtdb.europe-west1.firebasedatabase.app',
  owner: '/t/fe124ebdd55b5d215a0eb732b4a83f2f/owner.json',
  sessionKey: 'ct_auth_v1',      /* the key the tracker reads */
  keepKey: 'c1_tracker'          /* our own copy, refresh token only */
};

function readKeep() {
  try { return JSON.parse(localStorage.getItem(CFG.keepKey) || 'null'); } catch (e) { return null; }
}
function writeKeep(obj) {
  try {
    if (obj) localStorage.setItem(CFG.keepKey, JSON.stringify(obj));
    else localStorage.removeItem(CFG.keepKey);
  } catch (e) { /* private mode */ }
}

function toSession(j) {
  return {
    idToken: j.idToken || j.id_token,
    refreshToken: j.refreshToken || j.refresh_token,
    expiresAt: Date.now() + (parseInt(j.expiresIn || j.expires_in, 10) || 3600) * 1000,
    email: j.email || (readKeep() || {}).e || null
  };
}

function post(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  }).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok) {
        var e = new Error((j && j.error && j.error.message) || ('HTTP_' + r.status));
        e.code = (j && j.error && j.error.message) || '';
        throw e;
      }
      return j;
    });
  });
}

/* one read of the owner record: proves this session is the tracker's owner */
function ownerOk(idToken) {
  return fetch(CFG.db + CFG.owner + '?auth=' + encodeURIComponent(idToken), { cache: 'no-store' })
    .then(function (r) { return r.ok; })
    .catch(function () { return false; });
}

/* write the session where the tracker looks for it */
function publish(sess) {
  try {
    localStorage.setItem(CFG.sessionKey, JSON.stringify({
      idToken: sess.idToken,
      refreshToken: sess.refreshToken,
      expiresAt: sess.expiresAt,
      email: sess.email
    }));
    return true;
  } catch (e) { return false; }
}

function refresh(rt) {
  return fetch('https://securetoken.googleapis.com/v1/token?key=' + CFG.apiKey, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(rt)
  }).then(function (r) {
    return r.json().then(function (j) {
      if (!r.ok) throw new Error('REFRESH_FAILED');
      return toSession(j);
    });
  });
}

var TRACKER = {
  cfg: CFG,

  /* the tracker's own stored session, if this browser already has one */
  existing: function () {
    try {
      var s = JSON.parse(localStorage.getItem(CFG.sessionKey) || 'null');
      return s && s.refreshToken ? s : null;
    } catch (e) { return null; }
  },

  /* sign in with an email + password (route: he types the tracker password once) */
  signIn: function (email, pass) {
    return post('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + CFG.apiKey,
      { email: email, password: pass, returnSecureToken: true }).then(toSession);
  },

  /* same password as the Connect One account (route: one account for both) */
  signUp: function (email, pass) {
    return post('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + CFG.apiKey,
      { email: email, password: pass, returnSecureToken: true }).then(toSession);
  },

  /* is this session allowed to read the tracker's owner record? */
  ownerOk: ownerOk,

  /* make sure the tracker will open signed in. Resolves true when it will. */
  ensure: function () {
    var keep = readKeep();
    var self = this;
    var start;
    if (keep && keep.rt) start = refresh(keep.rt).catch(function () { return null; });
    else {
      var ex = self.existing();
      if (!ex) return Promise.resolve(false);
      start = refresh(ex.refreshToken).catch(function () { return null; });
    }
    return start.then(function (sess) {
      if (!sess) { writeKeep(null); return false; }
      return ownerOk(sess.idToken).then(function (ok) {
        if (!ok) return false;
        publish(sess);
        writeKeep({ rt: sess.refreshToken, e: sess.email });
        return true;
      });
    }).catch(function () { return false; });
  },

  /* remember a working session after a manual sign-in */
  remember: function (sess) {
    publish(sess);
    writeKeep({ rt: sess.refreshToken, e: sess.email });
  },

  forget: function () {
    writeKeep(null);
    try { localStorage.removeItem(CFG.sessionKey); } catch (e) { /* ignore */ }
  }
};

root.TRACKER = TRACKER;
})(typeof window !== 'undefined' ? window : this);
