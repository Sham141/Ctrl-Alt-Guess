const app = document.querySelector('#app');
const notice = document.querySelector('#notice');
const names = { online: 'Online Interns', offline: 'Offline Interns' };
const search = new URLSearchParams(location.search);
let room = (search.get('room') || '').toUpperCase();
const joining = search.get('join') === '1';
const storageKey = () => 'emoji-room:' + room + (joining ? ':player' : ':host');
const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
let key = read(storageKey());
let state = null;
let signature = '';
let clockEnd = 0;
let busy = false;
let hidden = false;
let sound = read('emoji-sound') === 'on';
let audio;
let noticeTimer;
let revision = 0;

const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const button = (action, label, classes = '', disabled = false) =>
  '<button type="button" data-action="' + action + '" class="' + classes + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';
function joinLink() {
  const url = new URL('/?room=' + room + '&join=1', location.origin);
  if (['localhost', '127.0.0.1'].includes(url.hostname) && state.lanAddress) url.hostname = state.lanAddress;
  return url.href;
}

function message(text) {
  notice.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice.textContent = ''; }, 4500);
}

function soundLabel() {
  const control = document.querySelector('#sound');
  control.textContent = sound ? 'Sound on' : 'Sound off';
  control.setAttribute('aria-pressed', sound);
}

function chime(notes) {
  if (!sound || !audio || audio.state !== 'running') return;
  notes.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const time = audio.currentTime + index * 0.12;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.05, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.2);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.2);
  });
}

function celebrate() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < 42; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti';
    piece.style.left = Math.random() * 100 + 'vw';
    piece.style.background = ['var(--cobalt)', 'var(--text)', 'var(--ice)', 'var(--cyan)'][i % 4];
    piece.style.animationDelay = Math.random() * 0.6 + 's';
    piece.style.setProperty('--drift', (Math.random() * 200 - 100) + 'px');
    document.body.append(piece);
    setTimeout(() => piece.remove(), 3500);
  }
}

async function api(path, data) {
  const response = await fetch('/api/games' + path, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + (key || ''), 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store'
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}

function landing() {
  return '<section class="hero"><div><p class="eyebrow">The emoji showdown</p>' +
    '<h1>Ctrl + Alt +<br><strong>Guess.</strong></h1><p class="hero-copy">Two teams. Two levels. One winner.</p>' +
    '<div class="actions">' + button('create', 'Host a game &nbsp; ↗', 'primary') +
    button('join-form', 'Join a game') + button('help', 'How to play') + '</div></div>' +
    '<div class="hero-visual" aria-hidden="true"><div class="tiles"><span>⌃</span><span>⌥</span><span>?</span></div></div></section>' +
    '<div class="team-strip"><div class="online"><p class="team-label">💻 &nbsp; Online Interns</p></div><span class="meta">VS</span>' +
    '<div class="offline"><p class="team-label">🏢 &nbsp; Offline Interns</p></div></div>';
}

function joinForm() {
  return '<section class="narrow card stack"><p class="eyebrow">Player registration</p><h1>Join the game</h1>' +
    (state && state.screen !== 'lobby' ? '<p>The game has already started.</p>' :
      '<form id="join"><label>Room code<input name="room" required maxlength="6" minlength="6" pattern="[A-Fa-f0-9]{6}" value="' + esc(room) + '"></label>' +
      '<label>Your name<input name="name" autocomplete="nickname" required maxlength="32" placeholder="e.g. Sham"></label>' +
      '<label>Your team<select name="team" required><option value="">Choose your team</option><option value="online">Online Interns</option><option value="offline">Offline Interns</option></select></label>' +
      '<button class="primary">Join game</button></form>') + '</section>';
}

function rules(live) {
  return '<section class="card narrow stack"><p class="eyebrow">How to play</p><h1>Game rules</h1><ol class="rules">' +
    '<li>Each team gets five questions per round. Online starts Medium and Offline starts Hard.</li>' +
    '<li>One player is randomly selected to answer. Teammates may discuss, and a team typist can submit for the selected player on a shared device.</li>' +
    '<li>Faster answers earn more points. Medium gives you 30 seconds for 5–10 points. Hard gives you 45 seconds for 10–20 points.</li>' +
    '<li>Keep guessing until the timer expires. The other team can then steal in 10 seconds for 3–5 points in Medium or 5–10 in Hard.</li>' +
    '<li>Give your best guess without searching or using AI. The game scores correct answers automatically.</li>' +
    '<li>The higher score wins. In a tie-break, the first selected player to submit a correct answer within 20 seconds earns the winning point.</li></ol>' +
    '<div class="actions">' + (live ? button('practice', 'Practice question →', 'primary') + button('back', 'Back to lobby') :
      state ? '' : button('home', 'Back to home')) + '</div></section>';
}

function scores() {
  return '<div class="split">' + Object.entries(names).map(([team, name]) =>
    '<div class="card score ' + team + '"><span class="team-label">' + name + '</span><strong>' + state.scores[team] +
    '</strong><small>' + state.stats[team].correct + ' correct · ' + state.stats[team].steals + ' steals</small></div>').join('') + '</div>';
}

function lobby() {
  const player = state.players.find(person => person.id === state.player);
  const localNames = state.players.filter(person => state.browserPlayers.includes(person.id)).map(person => esc(person.name));
  const rosters = Object.entries(names).map(([team, label]) => {
    const players = state.players.filter(person => person.team === team);
    return '<section class="card ' + team + '"><div class="spread"><h2 class="team-label">' + label +
      '</h2><span class="meta">' + players.length + ' joined</span></div><ul class="roster">' +
      (players.map(person => '<li>' + esc(person.name) + (state.host ?
        '<button data-action="remove" data-id="' + person.id + '" aria-label="Remove ' + esc(person.name) + '">×</button>' : '') + '</li>').join('') ||
        '<li class="muted">Waiting for players</li>') + '</ul></section>';
  }).join('');
  return '<section class="stack"><div class="spread"><div><p class="eyebrow">Room ' + room +
    '</p><h1>Game lobby</h1></div>' + (state.host ? button('copy', 'Copy player link ↗', 'primary') : '') + '</div>' +
    '<p class="muted">' + (state.host ? 'Share the room link with both teams. Each team can register its players in one browser.' :
      'Registered on this browser: ' + localNames.join(', ') + '. Waiting for the host to start.') + '</p>' +
    (state.host ? '<label>Player link<input id="join-link" readonly value="' + esc(joinLink()) + '"></label>' : '') +
    '<div class="split">' + rosters + '</div>' +
    (player ? '<form id="add-player" class="card roster-form"><input type="hidden" name="team" value="' + esc(player.team) +
      '"><label>Add another player to ' + names[player.team] +
      '<input name="name" required maxlength="32" autocomplete="off" placeholder="Player name"></label>' +
      '<button class="primary">Add player</button></form>' : '') +
    (state.host ? '<div class="actions">' + button('rules', 'Continue to rules →', 'primary',
      !Object.keys(names).every(team => state.players.some(person => person.team === team))) + '</div>' : '') + '</section>';
}

function practice() {
  return '<section class="card stack center narrow"><p class="eyebrow">Unscored practice</p><h1>Try this one</h1>' +
    '<p class="meta">Theme: ' + esc(state.question.category) + '</p><p class="emojis">' + esc(state.question.emojis) + '</p>' +
    (state.question.answer ? '<p class="answer">' + esc(state.question.answer) + '</p>' : '') +
    (state.host ? state.question.answer ? button('round', 'Continue to Medium →', 'primary') :
      button('reveal', 'Reveal answer', 'primary') : '') + '</section>';
}

function roundIntro() {
  const medium = state.round === 'medium';
  return '<section class="card stack center narrow"><p class="eyebrow">Round ' + (medium ? '01' : '02') + '</p>' +
    '<p class="emojis" aria-hidden="true">' + (medium ? '⚡' : '🔥') + '</p><h1>' + (medium ? 'Medium' : 'Hard') + '</h1>' +
    '<p>' + (medium ? '30 seconds · 5–10 points · 3–5 for a steal' : '45 seconds · 10–20 points · 5–10 for a steal') + '</p>' +
    (state.host ? button('play', 'First question →', 'primary') : '') + '</section>';
}

function hostControls() {
  const { phase, running, round } = state;
  const tie = round === 'tie';
  const clock = button('clock', running ? 'Pause timer' : phase === 'ready' ? 'Start timer' : 'Resume timer', 'primary');
  if (phase === 'resolved') return button('next', 'Continue →', 'primary');
  if (phase === 'offer') return button('steal', 'Offer steal →', 'primary') + button('reveal', 'Reveal answer');
  if (tie) return clock;
  return clock + button('reveal', 'Reveal answer');
}

function answerForm() {
  if (!state.turn) return '';
  const hint = state.running ? '' : state.phase === 'ready' || state.phase === 'steal'
    ? 'Waiting for the host to start the timer.' : 'The host paused the timer.';
  const label = state.browserPlayers.length > 1 ? 'Answer for ' + esc(state.answeringPlayer) : 'Your answer';
  return '<form id="answer-form" data-turn="' + esc(state.turn) + '">' +
    '<label>' + label + '<input name="answer" required maxlength="120" autocomplete="off" spellcheck="false"></label>' +
    '<button class="primary"' + (state.running ? '' : ' disabled') + '>Submit answer</button>' +
    (hint ? '<p class="meta">' + hint + '</p>' : '') + '</form>';
}

function gameplay() {
  const tie = state.round === 'tie';
  const medium = state.round === 'medium';
  const number = state.index + 1;
  const roundName = tie ? 'Tie-break' : medium ? 'Round 01 / Medium' : 'Round 02 / Hard';
  const steal = state.phase === 'steal';
  const waiting = state.phase === 'offer';
  const team = waiting ? (state.active === 'online' ? 'offline' : 'online') : state.active;
  const playerLine = tie ? Object.values(state.picked).map(esc).join(' &nbsp; vs &nbsp; ') :
    waiting ? names[team] + ' can steal' : esc(state.picked);
  return '<section class="stack"><div class="spread meta"><span>' + roundName + '</span><span>Question ' + number +
    (tie ? ' / 3' : ' / 10') + '</span></div><progress aria-label="Round progress" value="' + number + '" max="' + (tie ? 3 : 10) + '"></progress>' +
    scores() + '<div class="card board"><div class="spread" style="width:100%"><span class="eyebrow">Theme: ' + esc(state.question.category) +
    '</span>' + (state.phase !== 'resolved' && !waiting ? '<span class="clock" aria-label="Seconds remaining"></span>' : '') +
    (tie ? '<span class="meta">1 deciding point</span>' : waiting || state.phase === 'resolved' ? '' :
      '<span class="meta" id="available-points"></span>') + '</div>' +
    '<p class="team-label ' + team + '">' + (tie ? 'First correct answer wins' :
      (steal ? 'Steal · ' : '') + names[team]) + '</p><p class="pick ' + (tie ? '' : team) + '">' + playerLine +
    (state.turn && state.browserPlayers.length === 1 ? ' · Your turn' : '') + '</p><p class="emojis">' + esc(state.question.emojis) + '</p>' +
    answerForm() +
    (state.question.answer ? '<p class="answer">' + esc(state.question.answer) + '</p>' : '') +
    (state.result ? '<p class="meta">' + esc(state.result) + '</p>' : '') + '</div>' +
    (state.host ? '<div class="actions">' + (hidden ? '' : hostControls()) + '</div>' : '') + '</section>';
}

function results() {
  const halftime = state.screen === 'halftime';
  const lead = state.scores.online - state.scores.offline;
  let title = 'Halftime scoreboard';
  if (!halftime) title = names[state.winner] || (state.winner === 'draw' ? 'It’s a draw' : 'It’s a tie');
  const subtitle = halftime ? (lead === 0 ? 'The scores are level.' :
    names[lead > 0 ? 'online' : 'offline'] + ' lead by ' + Math.abs(lead) + ' points.') :
    state.winner && state.round === 'tie' && state.winner !== 'draw' ? 'Won in the tie-break.' : '';
  return '<section class="card stack narrow"><p class="eyebrow">' +
    (halftime ? 'Medium complete' : names[state.winner] ? 'Game winner' : 'Final scores') + '</p><h1>' + title + '</h1>' +
    (subtitle ? '<p class="muted">' + subtitle + '</p>' : '') + scores() + '<div class="actions">' +
    (state.host ? halftime ? button('round', 'Continue to Hard →', 'primary') :
      (state.winner === null ? button('tiebreak', 'Start tie-break →', 'primary') : '') + button('reset', 'Play again') : '') + '</div></section>';
}

function render() {
  if (!state) { app.innerHTML = joining ? joinForm() : landing(); return; }
  if (joining && !state.player) {
    if (app.querySelector('#join') && state.screen === 'lobby') return;
    app.innerHTML = joinForm();
    return;
  }
  const screens = { lobby, rules: () => rules(state.host), practice, round: roundIntro, game: gameplay, halftime: results, final: results };
  const previous = app.querySelector('#answer-form');
  const previousRoster = state.screen === 'lobby' ? app.querySelector('#add-player input[name="name"]') : null;
  const draft = previous && previous.dataset.turn === state.turn ? previous.elements.answer : previousRoster;
  const focused = draft && document.activeElement === draft;
  app.innerHTML = screens[state.screen]();
  const input = app.querySelector('#answer-form input, #add-player input[name="name"]');
  if (input && draft) {
    input.value = draft.value;
    if (focused) {
      input.focus();
      input.setSelectionRange(draft.selectionStart, draft.selectionEnd);
    }
  }
  if (state.host && state.screen !== 'lobby') {
    app.insertAdjacentHTML('beforeend', '<div class="actions" style="margin-top:14px">' +
      (state.screen === 'game' ? button('controls', hidden ? 'Show controls' : 'Hide controls') : '') +
      (state.screen !== 'final' ? button('reset', 'Reset game') : '') + '</div>');
  }
  paintClock();
}

function paintClock() {
  const clock = app.querySelector('.clock');
  if (!clock || !state) return;
  const remaining = Math.max(0, state.running ? clockEnd - performance.now() : state.milliseconds);
  const seconds = Math.ceil(remaining / 1000);
  const { duration, min, max } = state.turnLimits;
  clock.textContent = seconds;
  clock.classList.toggle('urgent', seconds <= 5);
  clock.style.setProperty('--arc', remaining / duration * 100 + '%');
  const points = app.querySelector('#available-points');
  if (points) {
    const label = Math.round(min + (max - min) * remaining / duration) + ' pts available';
    if (points.textContent !== label) points.textContent = label;
  }
}

function accept(next) {
  clockEnd = performance.now() + next.milliseconds;
  const prior = state;
  state = next;
  const { milliseconds, ...stable } = next;
  const newSignature = JSON.stringify(stable);
  if (signature !== newSignature) {
    signature = newSignature;
    render();
    if (prior && next.screen === 'final' && names[next.winner] && prior.screen !== 'final') {
      celebrate();
      chime([523, 659, 784, 1047]);
    } else if (prior && next.phase === 'resolved' && prior.phase !== 'resolved') {
      const gainedPoints = Object.keys(names).some(team => next.scores[team] > prior.scores[team]);
      chime(gainedPoints ? [523, 784] : [392]);
    }
  }
  paintClock();
}

async function poll() {
  if (!room || busy) return;
  const captured = revision;
  try {
    const next = await api('/' + room);
    if (captured === revision && !busy) accept(next);
  } catch (error) {
    if (captured !== revision) return;
    if (!state) message(error.message);
  }
}

async function click(action, id) {
  if (busy) return;
  if (action === 'join-form') { location.href = '/?join=1'; return; }
  if (action === 'help') { app.innerHTML = rules(false); return; }
  if (action === 'home') { render(); return; }
  if (action === 'controls') { hidden = !hidden; render(); return; }
  if (action === 'copy') {
    try { await navigator.clipboard.writeText(joinLink()); message('Player link copied.'); }
    catch { app.querySelector('#join-link').select(); message('Copy the selected player link.'); }
    return;
  }
  if (action === 'reset' && !confirm('Clear the scores and return to the lobby with the same players?')) return;
  busy = true;
  revision++;
  try {
    if (action === 'create') {
      const created = await api('', {});
      room = created.state.code;
      key = created.key;
      save(storageKey(), key);
      history.replaceState(null, '', '/?room=' + room);
      accept(created.state);
    } else {
      accept(await api('/' + room + '/action', { action, id }));
    }
  } catch (error) { message(error.message); }
  finally { busy = false; }
}

app.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) click(control.dataset.action, control.dataset.id);
});

app.addEventListener('submit', async event => {
  if (event.target.id === 'answer-form') {
    event.preventDefault();
    if (busy || !state.running || !state.turn) return;
    const input = event.target.elements.answer;
    const answer = input.value.trim();
    if (!answer) { message('Enter an answer.'); return; }
    busy = true;
    revision++;
    try {
      const result = await api('/' + room + '/answer', { answer, turn: event.target.dataset.turn });
      accept(result.state);
      if (!result.correct) {
        message('Try another answer.');
        input.focus();
        input.select();
      }
    } catch (error) { message(error.message); }
    finally { busy = false; }
    return;
  }
  const adding = event.target.id === 'add-player';
  if (event.target.id !== 'join' && !adding) return;
  event.preventDefault();
  if (busy) return;
  const data = Object.fromEntries(new FormData(event.target));
  const target = adding ? room : data.room.trim().toUpperCase();
  busy = true;
  revision++;
  try {
    const joined = await api('/' + target + '/join', data);
    room = target;
    key = joined.key;
    save(storageKey(), key);
    history.replaceState(null, '', '/?room=' + room + '&join=1');
    if (adding) event.target.reset();
    accept(joined.state);
    if (adding) app.querySelector('#add-player input[name="name"]')?.focus();
  } catch (error) { message(error.message); }
  finally { busy = false; }
});

document.querySelector('#full').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { message('Fullscreen is unavailable in this browser.'); }
});

document.querySelector('#sound').addEventListener('click', async () => {
  if (!('AudioContext' in window)) { message('Sound is unavailable in this browser.'); return; }
  sound = !sound;
  if (sound) {
    audio ??= new AudioContext();
    await audio.resume();
    chime([523, 659]);
  }
  save('emoji-sound', sound ? 'on' : 'off');
  soundLabel();
});

document.addEventListener('keydown', event => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input, select, textarea, button')) return;
  const shortcuts = { ' ': 'clock', s: 'steal', r: 'reveal', n: 'next', h: 'controls' };
  const pressed = event.key.toLowerCase();
  if (pressed === 'f' || pressed === 'm') document.querySelector(pressed === 'f' ? '#full' : '#sound').click();
  if (!state?.host || !shortcuts[pressed]) return;
  const action = shortcuts[pressed];
  if (app.querySelector('[data-action="' + action + '"]:enabled') ||
      (hidden && state.screen === 'game' && hostControls().includes('data-action="' + action + '"'))) {
    event.preventDefault();
    click(action);
  }
});

soundLabel();
render();
poll();
setInterval(poll, 750);
setInterval(paintClock, 100);
