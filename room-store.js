const roomLifetimeSeconds = 24 * 60 * 60;
const rooms = new Map();
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const onVercel = process.env.VERCEL === '1';
const keyFor = code => 'ctrl-alt-guess:room:' + code;

class RoomStoreError extends Error {}

const readRoom = "return redis.call('GET', KEYS[1])";
const replaceRoom = `
  local current = redis.call('GET', KEYS[1])
  if current ~= ARGV[1] then return {0, current} end
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  return {1}
`;

function useRedis() {
  if (url && token) return true;
  if (onVercel || url || token) {
    throw new RoomStoreError('Shared room storage is not configured. Connect Upstash Redis and redeploy.');
  }
  return false;
}

async function redis(command) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(5000)
    });
    const data = await response.json();
    if (!response.ok || data.error || !Object.hasOwn(data, 'result')) throw Error();
    return data.result;
  } catch {
    throw new RoomStoreError('Shared room storage is temporarily unavailable. Try again.');
  }
}

async function read(code) {
  if (!useRedis()) return rooms.get(code) ?? null;
  return redis(['EVAL', readRoom, 1, keyFor(code)]);
}

async function create(game) {
  const value = JSON.stringify(game);
  if (useRedis()) {
    return (await redis(['SET', keyFor(game.code), value, 'NX', 'EX', roomLifetimeSeconds])) === 'OK';
  }
  if (rooms.has(game.code)) return false;
  rooms.set(game.code, value);
  return true;
}

async function replace(game, previous) {
  const value = JSON.stringify(game);
  if (useRedis()) {
    const [saved, current] = await redis([
      'EVAL', replaceRoom, 1, keyFor(game.code), previous, value, roomLifetimeSeconds
    ]);
    return { saved: saved === 1, current: current || null };
  }
  const current = rooms.get(game.code) ?? null;
  if (current !== previous) return { saved: false, current };
  rooms.set(game.code, value);
  return { saved: true };
}

module.exports = { read, create, replace, RoomStoreError };
