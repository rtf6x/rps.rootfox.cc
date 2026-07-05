// public/js/ws.js
(function () {
  function normalizePayload(type, arg) {
    if (arg !== null && typeof arg === 'object' && !Array.isArray(arg)) return arg;
    if (type === 'setName' && typeof arg === 'string') return { name: arg };
    if (type === 'setReady') return { ready: !!arg };
    if (type === 'setVisibility') return { public: !!arg };
    if (type === 'choose' && typeof arg === 'string') return { choice: arg };
    return arg;
  }

  window.createGameSocket = function createGameSocket(url) {
    const handlers = {};
    const queue = [];
    const ws = new WebSocket(url);
    let id = null;

    function flushQueue() {
      while (queue.length && ws.readyState === WebSocket.OPEN) {
        ws.send(queue.shift());
      }
    }

    ws.onopen = function () {
      flushQueue();
    };

    ws.onmessage = function (e) {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      const type = msg.type;
      const payload = msg.payload;

      if (type === 'connected') {
        id = payload && payload.id;
        (handlers.connect || []).forEach(function (fn) { fn(); });
      }

      (handlers[type] || []).forEach(function (fn) { fn(payload); });
    };

    return {
      get id() { return id; },
      on: function (type, fn) {
        (handlers[type] ||= []).push(fn);
      },
      emit: function (type, arg) {
        const data = JSON.stringify({
          type: type,
          payload: normalizePayload(type, arg)
        });
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(data);
        } else {
          queue.push(data);
        }
      }
    };
  };
})();
