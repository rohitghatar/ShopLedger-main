(function () {
  var eventKey = 'shopledger.session-event';
  var channel;
  try { if (window.BroadcastChannel) channel = new window.BroadcastChannel('shopledger-session'); } catch (error) {}

  function announce(type) {
    // Notifications contain no usernames, cookies or CSRF tokens.
    var message = { type: type, id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) };
    try { if (channel) channel.postMessage(message); } catch (error) {}
    try {
      window.localStorage.setItem(eventKey, JSON.stringify(message));
      window.localStorage.removeItem(eventKey);
    } catch (error) {}
  }
  function create(options) {
    var generation = 0;
    var identity = null;
    var ended = false;
    var checking = false;
    var checkAgain = false;
    var seen = new Set();
    function visibility(value) {
      if (document.documentElement) document.documentElement.style.visibility = value;
    }
    function end(broadcast) {
      if (ended) return;
      ended = true;
      generation++;
      identity = null;
      visibility('hidden');
      try { options.clear(); }
      finally {
        if (broadcast) announce('logout');
        if (window.location.replace) window.location.replace('/login');
        else window.location.assign('/login');
      }
    }
    function check() {
      if (ended) return;
      visibility('hidden');
      if (checking) { checkAgain = true; return; }
      checking = true;
      var x = new XMLHttpRequest();
      x.open('GET', '/api/auth/session');
      x.timeout = 10000;
      var finished = false;
      function complete() {
        if (finished || ended) return;
        finished = true;
        checking = false;
        // A login event during this request requires another check with the new cookie.
        if (checkAgain) { checkAgain = false; check(); return; }
        if (x.status === 401) { end(true); return; }
        var data;
        try { data = JSON.parse(x.responseText); } catch (error) {}
        if (x.status !== 200 || !data || !data.user || typeof data.user.username !== 'string' ||
            ['admin', 'cashier'].indexOf(data.user.role) === -1 || typeof data.csrfToken !== 'string' || !data.csrfToken) {
          // An unavailable server must not reveal a stale private screen.
          end(false);
          return;
        }
        var nextIdentity = JSON.stringify([data.user.username, data.user.role, data.csrfToken]);
        if (identity !== nextIdentity) {
          generation++;
          if (identity !== null) options.clear();
          identity = nextIdentity;
          options.validated(data);
        }
        visibility('visible');
      }
      x.onload = complete;
      x.onerror = x.ontimeout = x.onabort = complete;
      x.send();
    }
    function receive(message) {
      if (ended || !message || ['logout', 'changed'].indexOf(message.type) === -1 ||
          typeof message.id !== 'string' || message.id.length > 128 || seen.has(message.id)) return;
      seen.add(message.id);
      if (seen.size > 64) seen.delete(seen.values().next().value);
      if (message.type === 'logout') { end(false); return; }
      // Clear immediately on account switching, before waiting for the new identity.
      generation++;
      identity = null;
      visibility('hidden');
      options.clear();
      check();
    }
    if (channel) channel.onmessage = function (event) { receive(event.data); };
    if (window.addEventListener) {
      window.addEventListener('storage', function (event) {
        if (event.key !== eventKey || !event.newValue || event.newValue.length > 2048) return;
        try { receive(JSON.parse(event.newValue)); } catch (error) {}
      });
      window.addEventListener('focus', function () { if (document.visibilityState !== 'hidden') check(); });
      window.addEventListener('pagehide', function () { visibility('hidden'); });
      window.addEventListener('pageshow', function (event) { if (event.persisted) check(); });
    }
    if (document.addEventListener) document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') visibility('hidden'); else check();
    });
    return { check: check, end: end, capture: function () { return generation; },
      current: function (ticket) { return !ended && ticket === generation; } };
  }
  window.ShopLedgerSession = { create: create, announce: announce };
})();
