// public/js/room.js
(function () {
  const roomId = document.body.getAttribute('data-room-id');
  const socket = createGameSocket(
    (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws'
  );
  const t = (k) => (window.i18n && window.i18n.t) ? window.i18n.t(k) : k;

  // ---------- DOM ----------
  let myId = null;
  const el = {
    players: document.getElementById('players'),
    name: document.getElementById('name'),
    saveNameBtn: document.getElementById('saveNameBtn'),
    readyBtn: document.getElementById('readyBtn'),
    lobby: document.getElementById('lobby'),
    reveal: document.getElementById('reveal'),
    results: document.getElementById('results'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
    publicToggle: document.getElementById('publicToggle'),
    publicToggleLabel: document.getElementById('publicToggleLabel'),
  };

  let overlay = null, panel = null, digitWrap = null, digitA = null, digitB = null, useA = true, overlayChoices = null;

  function buildOverlay() {
    overlay = document.createElement('div');
    overlay.id = 'timerOverlay';

    panel = document.createElement('div');
    panel.className = 'panel';

    digitWrap = document.createElement('div');
    digitWrap.className = 'digit-wrap';

    // double-buffer digits for smooth crossfade
    digitA = document.createElement('div');
    digitA.className = 'digit';
    digitB = document.createElement('div');
    digitB.className = 'digit';
    digitWrap.appendChild(digitA);
    digitWrap.appendChild(digitB);

    overlayChoices = document.createElement('div');
    overlayChoices.className = 'overlay-choices';

    panel.appendChild(digitWrap);
    panel.appendChild(overlayChoices);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    // initial choices
    rebuildOverlayChoices();

    // clicks on overlay choices
    overlay.addEventListener('click', (e) => {
      const btn = e.target.closest('.choice');
      if (!btn || !overlay.contains(btn)) return;
      const choice = btn.getAttribute('data-choice');
      if (!choice) return;
      markChoice(choice);
      socket.emit('choose', choice);
    });
  }

  function rebuildOverlayChoices() {
    if (!overlayChoices) return;
    overlayChoices.innerHTML = '';
    ['rock', 'paper', 'scissors'].forEach((key) => {
      const b = document.createElement('button');
      b.className = 'choice';
      b.setAttribute('data-choice', key);
      b.textContent = t('choice.' + key);
      overlayChoices.appendChild(b);
    });
    // restore selected highlight if any
    if (selectedChoice) markChoice(selectedChoice);
  }

  function showOverlay() {
    if (!overlay) buildOverlay();
    rebuildOverlayChoices(); // refresh labels (i18n)
    overlay.classList.add('show');
    document.body.classList.add('overlay-active');
  }

  function hideOverlay() {
    document.body.classList.remove('overlay-active');
    if (!overlay) return;
    overlay.classList.remove('show');
    // hard remove after transition so it never sticks
    setTimeout(() => {
      overlay?.parentNode?.removeChild(overlay);
      overlay = panel = digitWrap = digitA = digitB = overlayChoices = null;
      useA = true;
    }, 220);
  }

  function setOverlayDigit(n) {
    if (!overlay) buildOverlay();
    const incoming = useA ? digitA : digitB;
    const outgoing = useA ? digitB : digitA;

    incoming.textContent = String(n);
    incoming.classList.remove('out');
    // restart 'in' animation
    void incoming.offsetWidth; // force reflow
    incoming.classList.add('in');

    if (outgoing && outgoing.textContent) {
      outgoing.classList.remove('in');
      void outgoing.offsetWidth;
      outgoing.classList.add('out');
    }
    useA = !useA;
  }

  // ---------- Name / Ready ----------
  const storedName = localStorage.getItem('rpsName');
  const defaultName = storedName || `Player-${Math.random().toString(36).slice(2, 6)}`;
  if (el.name) el.name.value = defaultName;

  socket.on('connect', () => {
    myId = socket.id;
    socket.emit('joinRoom', { roomId, name: el.name ? el.name.value : defaultName });
  });

  el.saveNameBtn && el.saveNameBtn.addEventListener('click', () => {
    const v = (el.name?.value || '').trim();
    if (!v) return;
    localStorage.setItem('rpsName', v);
    socket.emit('setName', v);
  });

  let isReady = false;
  function updateReadyButton() {
    if (el.readyBtn) el.readyBtn.textContent = isReady ? t('room.readyBtn.notReady') : t('room.readyBtn.ready');
  }
  el.readyBtn && el.readyBtn.addEventListener('click', () => {
    isReady = !isReady;
    updateReadyButton();
    socket.emit('setReady', isReady);
  });

  // Copy link
  el.copyLinkBtn && el.copyLinkBtn.addEventListener('click', async () => {
    const url = window.location.href;
    try{
      await navigator.clipboard.writeText(url);
      el.copyLinkBtn.textContent = t('header.copy_done');
      setTimeout(() => el.copyLinkBtn.textContent = t('header.copy_link'), 1200);
    }catch{ alert(url); }
  });

  // Visibility (host only)
  function setVisibilityUI(isHost, isPublic) {
    if (!el.publicToggle) return;
    el.publicToggle.checked = !!isPublic;
    el.publicToggle.disabled = !isHost;
    if (el.publicToggleLabel) {
      el.publicToggleLabel.textContent = isPublic ? (t('room.visibility.on') || 'Public') : (t('room.visibility.off') || 'Hidden');
    }
    const wrap = el.publicToggle.closest('.switch');
    if (wrap) wrap.classList.toggle('disabled', !isHost);
  }
  el.publicToggle && el.publicToggle.addEventListener('change', () => {
    socket.emit('setVisibility', el.publicToggle.checked);
    if (el.publicToggleLabel) {
      el.publicToggleLabel.textContent = el.publicToggle.checked ? (t('room.visibility.on') || 'Public') : (t('room.visibility.off') || 'Hidden');
    }
  });

  // ---------- Choices (highlight used by overlay too) ----------
  let selectedChoice = null;
  function markChoice(choice) {
    selectedChoice = choice;
    document.querySelectorAll('.choice').forEach(b => {
      const c = b.getAttribute('data-choice');
      b.classList.toggle('selected', c === choice);
    });
  }

  function sortByName(players) {
    return [...(players || [])].sort((a, b) => {
      const na = (a.name || '').toLowerCase();
      const nb = (b.name || '').toLowerCase();
      if (na !== nb) return na.localeCompare(nb);
      return (a.id || '').localeCompare(b.id || '');
    });
  }

  // ---------- Render players ----------
  function renderPlayers(state) {
    if (!el.players) return;
    el.players.innerHTML = '';
    sortByName(state.players).forEach(p => {
      const li = document.createElement('li');

      const dot = document.createElement('div');
      dot.className = 'dot' + (p.ready ? ' ready' : '');

      const nameWrap = document.createElement('div');
      nameWrap.className = 'name';
      // name + optional wins badge (shown only if server supplies p.wins)
      nameWrap.textContent = p.name;
      if (typeof p.wins === 'number') {
        const wins = document.createElement('span');
        wins.className = 'tag';
        wins.style.marginLeft = '8px';
        wins.textContent = `${p.wins}`;
        nameWrap.appendChild(wins);
      }

      const host = document.createElement('div');
      if (p.id === state.hostId) {
        host.textContent = 'host';
        host.className = 'host';
      }

      li.appendChild(dot);
      li.appendChild(nameWrap);
      li.appendChild(host);
      el.players.appendChild(li);
    });
  }

  // ---------- Socket state ----------
  socket.on('roomState', (state) => {
    renderPlayers(state);

    // keep ready button in sync from server
    const me = (state.players || []).find(p => p.id === myId);
    if (me) {
      isReady = !!me.ready;
      updateReadyButton();
    }

    const isHost = myId && state.hostId === myId;
    setVisibilityUI(!!isHost, state.isPublic);

    if (state.phase === 'lobby') {
      hideOverlay();
      el.lobby && el.lobby.classList.remove('hidden');
      el.reveal && el.reveal.classList.add('hidden');
      markChoice('__none__');
    } else if (state.phase === 'countdown') {
      // user may join mid-round -> ensure overlay is visible with current remaining seconds
      if (!overlay) {
        showOverlay();
        if (typeof state.countdownRemaining === 'number' && state.countdownRemaining > 0) {
          setOverlayDigit(state.countdownRemaining);
        }
      }
      el.lobby && el.lobby.classList.add('hidden');
      el.reveal && el.reveal.classList.add('hidden');
    } else if (state.phase === 'reveal') {
      hideOverlay();
      el.reveal && el.reveal.classList.remove('hidden');
      el.lobby && el.lobby.classList.add('hidden');
    }
  });

  socket.on('gameStarting', ({ seconds }) => {
    showOverlay();
    setOverlayDigit(seconds);
  });

  socket.on('tick', ({ seconds }) => {
    setOverlayDigit(seconds);
  });

  socket.on('results', ({ winnerChoice, winnerIds, players }) => {
    hideOverlay();
    if (!el.results) return;
    if (el.reveal) el.reveal.classList.remove('hidden');
    if (el.lobby) el.lobby.classList.add('hidden');

    el.results.innerHTML = '';
    const choiceLabel = {
      rock: t('choice.rock'),
      paper: t('choice.paper'),
      scissors: t('choice.scissors'),
      null: '—'
    };

    sortByName(players).forEach((p, idx) => {
      const card = document.createElement('div');
      card.className = 'result-card' + (winnerIds.includes(p.id) ? ' win' : '');
      card.style.animationDelay = (idx * 40) + 'ms';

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

  // Rebuild overlay choice labels if lang switched during countdown
  document.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'langSwitch' && overlay) {
      setTimeout(rebuildOverlayChoices, 0);
    }
  });
})();
