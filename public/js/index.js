// public/js/index.js
(function () {
  const t = (k, ...args) => (window.i18n && window.i18n.t) ? window.i18n.t(k, ...args) : k;

  const list = document.getElementById('roomsList');
  const empty = document.getElementById('noRooms');
  const refreshBtn = document.getElementById('refreshRooms');

  async function load() {
    try {
      const r = await fetch('/api/rooms', {cache: 'no-store'});
      const data = await r.json();
      render(data);
    } catch (e) { /* ignore */
    }
  }

  function render(rooms) {
    list.innerHTML = '';
    if (!rooms || rooms.length === 0) {
      empty.style.display = 'block';
      return;
    }
    empty.style.display = 'none';
    rooms.forEach((rm) => {
      const li = document.createElement('li');
      li.className = 'room-item';
      const left = document.createElement('div');
      left.className = 'left';
      const code = document.createElement('div');
      code.innerHTML = `<code>${rm.id}</code>`;
      const pill = document.createElement('div');
      pill.className = 'pill';
      pill.textContent = (t('index.public.players', rm.players) || `Players: ${rm.players}`);
      left.appendChild(code);
      left.appendChild(pill);

      const open = document.createElement('a');
      open.className = 'btn tiny';
      open.href = `/r/${rm.id}`;
      open.textContent = t('index.public.open') || 'Open';

      li.appendChild(left);
      li.appendChild(open);
      list.appendChild(li);
    });
  }

  refreshBtn && refreshBtn.addEventListener('click', load);
  load();
  setInterval(load, 5000);
})();
