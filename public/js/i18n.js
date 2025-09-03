// public/js/i18n.js
(function(){
  const messages = {
    ru: {
      'title.index': 'Камень–Ножницы–Бумага — Socket RPS',
      'title.room': (id) => `Комната ${id} — Socket RPS`,
      'app.title': 'Камень–Ножницы–Бумага',
      'app.tagline': 'Мини-приложение на Socket.IO + EJS. Без регистрации, без БД.',

      // Landing
      'index.hero.lead': 'Создай комнату за секунду, отправь ссылку друзьям и играйте в реальном времени. Без регистрации и без базы данных.',
      'index.create.title': 'Создай комнату',
      'index.create.button': 'Создать комнату',

      'index.public.title': 'Публичные комнаты',
      'index.public.refresh': 'Обновить',
      'index.public.empty': 'Нет публичных комнат',
      'index.public.open': 'Открыть',
      'index.public.players': (n) => `Игроков: ${n}`,

      // Header
      'header.back': '← На главную',
      'header.copy_link': '🔗 Копировать ссылку',
      'header.copy_done': 'Ссылка скопирована!',

      // Room
      'room.header.room': 'Комната',
      'room.players': 'Игроки',
      'room.name': 'Твоё имя',
      'room.name_placeholder': 'Игрок',
      'room.save': 'Сохранить',
      'room.lobby.text': 'Нажми «Готов» и дождись остальных. Как только все будут готовы — начнётся раунд.',
      'room.readyBtn.ready': 'Готов',
      'room.readyBtn.notReady': 'Не готов',
      'room.countdown.hint': 'Выбери до конца таймера.',
      'room.reveal.title': 'Результаты',
      'room.visibility.on': 'Публичная',
      'room.visibility.off': 'Скрытая',

      // Choices
      'choice.rock': '✊ Камень',
      'choice.paper': '✋ Бумага',
      'choice.scissors': '✌️ Ножницы'
    },
    en: {
      'title.index': 'Rock–Paper–Scissors — Socket RPS',
      'title.room': (id) => `Room ${id} — Socket RPS`,
      'app.title': 'Rock–Paper–Scissors',
      'app.tagline': 'Tiny Socket.IO + EJS game. No signup, no database.',

      // Landing
      'index.hero.lead': 'Spin up a room in seconds, share the link with friends, and play in real time. No signup, no database.',
      'index.create.title': 'Create a room',
      'index.create.button': 'Create room',

      'index.public.title': 'Public rooms',
      'index.public.refresh': 'Refresh',
      'index.public.empty': 'No public rooms',
      'index.public.open': 'Open',
      'index.public.players': (n) => `Players: ${n}`,

      // Header
      'header.back': '← Home',
      'header.copy_link': '🔗 Copy link',
      'header.copy_done': 'Link copied!',

      // Room
      'room.header.room': 'Room',
      'room.players': 'Players',
      'room.name': 'Your name',
      'room.name_placeholder': 'Player',
      'room.save': 'Save',
      'room.lobby.text': 'Press “Ready” and wait for others. When everyone is ready, the round starts.',
      'room.readyBtn.ready': 'Ready',
      'room.readyBtn.notReady': 'Not ready',
      'room.countdown.hint': 'Pick before time runs out.',
      'room.reveal.title': 'Results',
      'room.visibility.on': 'Public',
      'room.visibility.off': 'Hidden',

      // Choices
      'choice.rock': '✊ Rock',
      'choice.paper': '✋ Paper',
      'choice.scissors': '✌️ Scissors'
    }
  };

  const SUPPORTED = ['en','ru'];

  function detectLang(){
    const saved = localStorage.getItem('rpsLang');
    if (saved && SUPPORTED.includes(saved)) return saved;
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
    const short = String(nav).toLowerCase().slice(0,2);
    return SUPPORTED.includes(short) ? short : 'en'; // default: EN
  }

  let current = detectLang();

  // t() now forwards arguments to function-based messages (e.g., players count)
  function t(key, ...args){
    const dict = messages[current] || messages.en;
    const val = dict[key];
    if (typeof val === 'function') return val(...args);
    return val || key;
  }

  function apply(){
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'))); });

    const page = document.body && document.body.getAttribute('data-page');
    if (page === 'index') document.title = t('title.index');
    if (page === 'room') document.title = t('title.room', window.__ROOM_ID__);

    const btn = document.getElementById('langSwitch');
    if (btn) btn.textContent = current.toUpperCase();
  }

  function setLang(lang){
    if (!SUPPORTED.includes(lang)) return;
    current = lang;
    localStorage.setItem('rpsLang', current);
    apply();
  }

  window.addEventListener('DOMContentLoaded', () => {
    apply();
    const btn = document.getElementById('langSwitch');
    if (btn) btn.addEventListener('click', () => setLang(current === 'ru' ? 'en' : 'ru'));
  });

  window.i18n = { t, setLang, get lang(){ return current; } };
})();
