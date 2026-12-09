/**
 * SmartAttend Shared Professor Authentication Helper
 * 1. Restores session state from localStorage so opening links in new tabs stays logged in.
 * 2. Verifies single-device SessionToken (flushing offline queues first if available).
 * 3. Provides a unified logoutUser() that completely clears sessionStorage AND localStorage.
 */
(function (global) {
  const SESSION_KEYS = [
    'smartattend_token',
    'token',
    'isAuthenticated',
    'userEmail',
    'sessionToken',
    'userName',
    'userId',
    'smartattend_offline_key'
  ];

  function syncStorageKey(key) {
    try {
      const val = sessionStorage.getItem(key) || localStorage.getItem(key);
      if (val) {
        sessionStorage.setItem(key, val);
        localStorage.setItem(key, val);
      }
      return val || '';
    } catch (_) {
      return '';
    }
  }

  function clearAllAuth() {
    try { sessionStorage.clear(); } catch (_) {}
    for (const k of SESSION_KEYS) {
      try { localStorage.removeItem(k); } catch (_) {}
    }
  }

  function logout() {
    clearAllAuth();
    global.location.replace('Login.html');
  }

  function requireAuth(options) {
    const opts = options || {};
    const hasAuth =
      sessionStorage.getItem('isAuthenticated') === 'true' ||
      localStorage.getItem('isAuthenticated') === 'true';

    if (!hasAuth) {
      global.location.replace('Login.html');
      return false;
    }

    for (const k of SESSION_KEYS) {
      syncStorageKey(k);
    }

    const userEmail = sessionStorage.getItem('userEmail') || localStorage.getItem('userEmail');
    const localToken = sessionStorage.getItem('sessionToken') || localStorage.getItem('sessionToken');
    const scriptUrl = global.SMART_ATTEND_CONFIG && global.SMART_ATTEND_CONFIG.SCRIPT_URL;

    if (opts.verifySession !== false && scriptUrl && userEmail && localToken) {
      fetch(`${scriptUrl}?sheet=professor&email=${encodeURIComponent(userEmail)}`)
        .then((res) => res.json())
        .then(async (data) => {
          if (data && data.length > 0) {
            if (data[0].SessionToken && data[0].SessionToken !== localToken) {
              if (global.SmartAttendOfflineQueue) {
                await global.SmartAttendOfflineQueue.syncAll({ silent: true }).catch(() => {});
              }
              alert('Session expired: You logged in from another device.');
              logout();
            } else if (typeof opts.onValidProfessor === 'function') {
              opts.onValidProfessor(data[0], userEmail);
            }
          }
        })
        .catch((err) => console.error('Session verification failed', err));
    }

    return true;
  }

  global.SmartAttendProfAuth = {
    requireAuth,
    logout,
    clearAllAuth
  };
  global.logoutUser = logout;
})(window);
