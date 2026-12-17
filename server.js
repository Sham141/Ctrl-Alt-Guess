const http = require('node:http');
const { readFile } = require('node:fs/promises');
const { randomBytes, randomInt } = require('node:crypto');
const path = require('node:path');
const { networkInterfaces } = require('node:os');
const bank = require('./questions');
const rooms = require('./room-store');

const teams = ['online', 'offline'];
const settings = { medium: [30, 10], hard: [45, 20], tie: [20, 1] };
const stealSeconds = 10;
const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/gradient-ascii.js': ['gradient-ascii.js', 'text/javascript']
};
const other = team => teams[1 - teams.indexOf(team)];
const token = () => randomBytes(24).toString('hex');

function fresh() {
  return {
    screen: 'lobby', round: 'medium', index: 0, active: 'online', picked: null,
    phase: 'ready', time: 30000, deadline: null, result: '', winner: null, turn: null,
    scores: { online: 0, offline: 0 },
    stats: { online: { correct: 0, steals: 0 }, offline: { correct: 0, steals: 0 } },
    drawn: { online: [], offline: [] }
  };
}

function draw(game, team) {
  const list = game.players.filter(player => player.team === team);
  let pool = list.filter(player => !game.drawn[team].includes(player.id));
  if (!pool.length) {
    game.drawn[team] = [];
    pool = list.length > 1 ? list.filter(player => player.id !== game.lastPick[team]) : list;
  }
  const selected = pool[randomInt(pool.length)];
  game.drawn[team].push(selected.id);
  game.lastPick[team] = selected.id;
  return selected.id;
}

function loadQuestion(game) {
  game.screen = 'game';
  game.phase = 'ready';
  game.deadline = null;
  game.time = settings[game.round][0] * 1000;
  game.result = '';
  game.turn = token();
  const first = game.round === 'medium' ? 'online' : 'offline';
  game.active = game.index % 2 ? other(first) : first;
  game.picked = game.round === 'tie'
    ? { online: draw(game, 'online'), offline: draw(game, 'offline') }
    : draw(game, game.active);
}

function resolve(game, message) {
  game.deadline = null;
  game.phase = 'resolved';
  game.result = message;
}

function updateClock(game, now = Date.now()) {
  if (!game.deadline || game.deadline > now) return;
  game.time = 0;
  game.deadline = null;
  if (game.round === 'tie') return resolve(game, 'Time is up. The teams are still tied.');
  if (game.phase === 'steal') return resolve(game, 'Steal time is up');
  game.phase = 'offer';
  game.result = 'Time is up';
}

function isSelected(game, player) {
  if (game.screen !== 'game' || !player || ['offer', 'resolved'].includes(game.phase)) return false;
  return player.id === (game.round === 'tie' ? game.picked[player.team] : game.picked);
}

function turnLimits(round, steal) {
  const [seconds, points] = settings[round];
  const max = steal ? points / 2 : points;
  return {
    duration: (steal ? stealSeconds : seconds) * 1000,
    min: Math.ceil(max / 2),
    max
  };
}

function normalizeAnswer(value) {
  return value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function submitAnswer(game, player, data, now) {
  updateClock(game, now);
  if (data.turn !== game.turn || !game.deadline) {
    return { status: 409, error: 'This turn is closed or the timer is paused.' };
  }
  if (!isSelected(game, player)) return { status: 403, error: 'Only the selected player can answer.' };
  const guess = typeof data.answer === 'string' && data.answer.length <= 120 ? normalizeAnswer(data.answer) : '';
  if (!guess) return { status: 400, error: 'Enter an answer of up to 120 characters.' };
  const [, , solution, aliases = []] = bank[game.round][game.index];
  if (![solution, ...aliases].some(answer => normalizeAnswer(answer) === guess)) return { correct: false };

  const steal = game.phase === 'steal';
  const { duration, min, max } = turnLimits(game.round, steal);
  const remaining = Math.min(game.deadline - now, duration);
  const points = Math.round(min + (max - min) * remaining / duration);
  game.scores[player.team] += points;
  game.stats[player.team][steal ? 'steals' : 'correct']++;
  if (game.round === 'tie') game.winner = player.team;
  const outcome = game.round === 'tie' ? ' won the tie-break' : steal ? ' won the steal' : ' answered correctly';
  resolve(game, player.name + outcome + ' (+' + points + (points === 1 ? ' point)' : ' points)'));
  return { correct: true };
}

function command(game, action, data) {
  updateClock(game);
  const { screen, phase, round, active } = game;
  if (action === 'reset') {
    Object.assign(game, fresh(), { lastPick: {} });
    return;
  }
  if (screen === 'lobby') {
    if (action === 'remove') {
      game.players = game.players.filter(player => player.id !== data.id);
      return;
    }
    if (action === 'rules' && teams.every(team => game.players.some(player => player.team === team))) {
      game.screen = 'rules';
      return;
    }
  }
  if (screen === 'rules' && action === 'back') { game.screen = 'lobby'; return; }
  if (screen === 'rules' && action === 'practice') { game.screen = 'practice'; return; }
  if (screen === 'practice' && action === 'reveal') { game.phase = 'resolved'; return; }
  if (screen === 'practice' && action === 'round') { game.screen = 'round'; return; }
  if (screen === 'round' && action === 'play') { loadQuestion(game); return; }
  if (screen === 'halftime' && action === 'round') {
    Object.assign(game, { screen: 'round', round: 'hard', index: 0 });
    return;
  }
  if (screen === 'final' && action === 'tiebreak' && game.winner === null) {
    Object.assign(game, { round: 'tie', index: 0 });
    loadQuestion(game);
    return;
  }
  if (screen !== 'game') throw Error('That control is unavailable.');
  if (action === 'clock' && ['ready', 'main', 'steal'].includes(phase)) {
    if (game.deadline) {
      game.time = game.deadline - Date.now();
      game.deadline = null;
    } else {
      game.deadline = Date.now() + game.time;
      if (phase === 'ready') game.phase = 'main';
    }
    return;
  }
  if (round !== 'tie') {
    if (action === 'steal' && phase === 'offer') {
      game.active = other(active);
      game.picked = draw(game, game.active);
      game.turn = token();
      game.phase = 'steal';
      game.result = '';
      game.time = stealSeconds * 1000;
      return;
    }
    if (action === 'reveal' && ['ready', 'main', 'offer', 'steal'].includes(phase)) {
      resolve(game, 'Answer revealed');
      return;
    }
  }
  if (action === 'next' && phase === 'resolved') {
    if (round === 'tie' && game.winner) { game.screen = 'final'; return; }
    if (game.index + 1 < bank[round].length) {
      game.index++;
      loadQuestion(game);
    } else if (round === 'medium') {
      game.screen = 'halftime';
    } else {
      game.screen = 'final';
      game.winner = teams.find(team => game.scores[team] > game.scores[other(team)]) ?? (round === 'tie' ? 'draw' : null);
    }
    return;
  }
  throw Error('That control is unavailable.');
}

function snapshot(game, key) {
  updateClock(game);
  const { code, screen, round, index, active, phase, scores, stats, deadline, result, winner, players } = game;
  const browserPlayers = players.filter(player => player.key === key);
  const selectedPlayer = browserPlayers.find(player => isSelected(game, player));
  const row = screen === 'practice' ? bank.practice : screen === 'game' ? bank[round][index] : null;
  const playerName = id => players.find(player => player.id === id)?.name;
  const picked = round === 'tie' && game.picked
    ? { online: playerName(game.picked.online), offline: playerName(game.picked.offline) }
    : playerName(game.picked);
  return {
    code, screen, round, index, active, phase, picked, scores, stats, result, winner,
    host: key === game.host, player: browserPlayers[0]?.id,
    browserPlayers: browserPlayers.map(player => player.id),
    turn: selectedPlayer ? game.turn : null,
    answeringPlayer: selectedPlayer?.name,
    turnLimits: screen === 'game' ? turnLimits(round, phase === 'steal') : null,
    lanAddress: key === game.host ? Object.values(networkInterfaces()).flat().find(address =>
      address.family === 'IPv4' && !address.internal)?.address : undefined,
    players: players.map(({ id, name, team }) => ({ id, name, team })),
    milliseconds: deadline ? Math.max(0, deadline - Date.now()) : game.time,
    running: Boolean(deadline),
    question: row ? { category: row[0], emojis: row[1], answer: phase === 'resolved' ? row[2] : null } : null
  };
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function applyAction(game, route, key, data, receivedAt) {
  if (route === 'join') {
    if (game.screen !== 'lobby') return { status: 409, error: 'This game has already started.' };
    const name = typeof data.name === 'string' ? data.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 32 || !teams.includes(data.team)) {
      return { status: 400, error: 'Enter a name and choose a team.' };
    }
    const browserPlayer = game.players.find(player => player.key === key);
    if (browserPlayer && browserPlayer.team !== data.team) {
      return { status: 409, error: 'This browser is registered to the other team. Use a separate browser profile for that team.' };
    }
    if (game.players.some(p => p.team === data.team && p.name.toLowerCase() === name.toLowerCase())) {
      return { status: 409, error: 'That name is already on this team. Add an initial to distinguish it.' };
    }
    const player = { id: randomBytes(8).toString('hex'), name, team: data.team, key: browserPlayer?.key ?? token() };
    game.players.push(player);
    return { status: 201, data: { key: player.key, state: snapshot(game, player.key) } };
  }
  if (route === 'action') {
    if (key !== game.host) return { status: 403, error: 'Only the host can control the game.' };
    command(game, data.action, data);
    return { status: 200, data: snapshot(game, key) };
  }
  const browserPlayers = game.players.filter(player => player.key === key);
  if (!browserPlayers.length) return { status: 403, error: 'Join the game to submit an answer.' };
  const player = browserPlayers.find(candidate => isSelected(game, candidate));
  const result = submitAnswer(game, player, data, receivedAt);
  if (result.error) return result;
  return { status: 200, data: { correct: result.correct, state: snapshot(game, key) }, changed: result.correct };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const file = files[url.pathname];
    if (req.method === 'GET' && file) {
      res.writeHead(200, { 'Content-Type': file[1] + '; charset=utf-8' });
      res.end(await readFile(path.join(__dirname, 'public', file[0])));
      return;
    }
    const key = req.headers.authorization?.slice(7);
    const match = /^\/api\/games\/([A-Z0-9]{6})(?:\/(join|action|answer))?$/.exec(url.pathname);
    if (req.method === 'GET' && match && !match[2]) {
      const stored = await rooms.read(match[1]);
      return stored ? json(res, 200, snapshot(JSON.parse(stored), key)) : json(res, 404, { error: 'Room not found.' });
    }
    if (req.method !== 'POST') return json(res, 404, { error: 'Page not found.' });
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return json(res, 413, { error: 'Request too large.' });
    }
    const receivedAt = Date.now();
    const data = JSON.parse(body || '{}');
    if (url.pathname === '/api/games') {
      const host = token();
      let game;
      do {
        const code = randomBytes(3).toString('hex').toUpperCase();
        game = { ...fresh(), code, host, players: [], lastPick: {} };
      } while (!(await rooms.create(game)));
      return json(res, 201, { key: host, state: snapshot(game, host) });
    }
    if (!match?.[2]) return json(res, 404, { error: 'Page not found.' });
    let stored = await rooms.read(match[1]);
    for (let attempt = 0; attempt < 8; attempt++) {
      if (!stored) return json(res, 404, { error: 'Room not found.' });
      const game = JSON.parse(stored);
      const result = applyAction(game, match[2], key, data, receivedAt);
      if (result.error) return json(res, result.status, { error: result.error });
      if (result.changed === false) return json(res, result.status, result.data);
      const update = await rooms.replace(game, stored);
      if (update.saved) return json(res, result.status, result.data);
      stored = update.current;
    }
    return json(res, 409, { error: 'The room changed while you were submitting. Try again.' });
  } catch (error) {
    if (!res.headersSent) json(res, error instanceof rooms.RoomStoreError ? 503 : 400, { error: error.message });
    else res.end();
  }
});

server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  console.log('Ctrl + Alt + Guess is running at http://localhost:' + server.address().port);
});
