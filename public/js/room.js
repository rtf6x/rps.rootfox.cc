(function () {
  const roomId = window.__ROOM_ID__;
  const socket = io();

  const el = {
    players: document.getElementById('players'),
    name: document.getElementById('name'),
    saveNameBtn: document.getElementById('saveNameBtn'),
    readyBtn: document.getElementById('readyBtn'),
    lobby: document.getElementById('lobby'),
    countdown: document.getElementById('countdown'),
    timer: document.getElementById('timer'),
    reveal: document.getElementById('reveal'),
    results: document.getElementById('results'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
  };

  // Default name from localStorage or random
  const storedName = localStorage.getItem('rpsName');
  el.name.value = storedName || `Игрок-${Math.random().toString(36).slice(2, 6)}`;

  // Join socket room
  socket.emit('joinRoom', {roomId, name: el.name.value});

  el.saveNameBtn.addEventListener('click', () => {
    const v = el.name.value.trim();
    if (!v) return;
    localStorage.setItem('rpsName', v);
    socket.emit('setName', v);
  });

  // Ready toggle
  let isReady = false;
  el.readyBtn.addEventListener('click', () => {
    isReady = !isReady;
    el.readyBtn.textContent = isReady ? 'Не готов' : 'Готов';
    socket.emit('setReady', isReady);
  });

  // Copy room link
  el.copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      el.copyLinkBtn.textContent = 'Ссылка скопирована!';
      setTimeout(() => el.copyLinkBtn.textContent = '🔗 Копировать ссылку', 1200);
    } catch (err) {
      alert(url);
    }
  });

  // Choice buttons
  let selectedChoice = null;

  function setSelected(btn) {
    document.querySelectorAll('.choice').forEach(b => b.classList.remove('selected'));
    if (btn) btn.classList.add('selected');
  }

  document.querySelectorAll('.choice').forEach(btn => {
    btn.addEventListener('click', () => {
      const choice = btn.getAttribute('data-choice');
      selectedChoice = choice;
      setSelected(btn);
      socket.emit('choose', choice);
    });
  });

  // Render players list
  function renderPlayers(state) {
    el.players.innerHTML = '';
    state.players.forEach(p => {
      const li = document.createElement('li');
      const dot = document.createElement('div');
      dot.className = 'dot' + (p.ready ? ' ready' : '');
      const name = document.createElement('div');
      name.textContent = p.name;
      const host = document.createElement('div');
      if (p.id === state.hostId) {
        host.textContent = 'хост';
        host.className = 'host';
      }
      li.appendChild(dot);
      li.appendChild(name);
      li.appendChild(host);
      el.players.appendChild(li);
    });
  }

  function show(stateName) {
    [el.lobby, el.countdown, el.reveal].forEach(x => x.classList.add('hidden'));
    if (stateName === 'lobby') el.lobby.classList.remove('hidden');
    if (stateName === 'countdown') el.countdown.classList.remove('hidden');
    if (stateName === 'reveal') el.reveal.classList.remove('hidden');
  }

  // Socket listeners
  socket.on('roomState', (state) => {
    renderPlayers(state);

    if (state.phase === 'lobby') {
      show('lobby');
      isReady = false;
      selectedChoice = null;
      setSelected(null);
      el.readyBtn.textContent = 'Готов';
    }
    if (state.phase === 'countdown') {
      show('countdown');
    }
    if (state.phase === 'reveal') {
      show('reveal');
    }
  });

  socket.on('gameStarting', ({seconds}) => {
    show('countdown');
    el.timer.textContent = seconds;
  });

  socket.on('tick', ({seconds}) => {
    el.timer.textContent = seconds;
  });

  socket.on('results', ({winnerChoice, winnerIds, players}) => {
    show('reveal');
    el.results.innerHTML = '';

    const choiceLabel = {
      rock: '✊ Камень',
      paper: '✋ Бумага',
      scissors: '✌️ Ножницы',
      null: '—'
    };

    players.forEach(p => {
      const card = document.createElement('div');
      card.className = 'result-card' + (winnerIds.includes(p.id) ? ' win' : '');
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = p.name;
      const c = document.createElement('div');
      c.className = 'choice';
      c.textContent = choiceLabel[p.choice || 'null'];
      card.appendChild(name);
      card.appendChild(c);
      el.results.appendChild(card);
    });
  });
})();
