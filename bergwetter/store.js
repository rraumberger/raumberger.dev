const PREFIX = 'bergwetter:';
const MAX_MOUNTAINS = 6;

export function read(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    remove(key);
    return fallback;
  }
}

export function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch { /* storage blocked */ }
}

function order() {
  const list = read('lru', []);
  return Array.isArray(list) ? list : [];
}

export function readData(id) {
  const data = read(`data:${id}`);
  const ok = data && Number.isFinite(data.savedAt) && Array.isArray(data.levels) && data.levels.length
    && data.levels.every((l) => l?.data?.hourly?.time?.length && l.data.daily?.time);
  if (data && !ok) remove(`data:${id}`);
  return ok ? data : null;
}

export function writeData(id, data) {
  const list = [id, ...order().filter((x) => x !== id)];
  while (list.length > MAX_MOUNTAINS) remove(`data:${list.pop()}`);
  // On a full quota drop the least recently used mountains until it fits.
  while (!write(`data:${id}`, data) && list.length > 1) remove(`data:${list.pop()}`);
  write('lru', list);
}

export function readFavorites() {
  const list = read('favorites', []);
  return Array.isArray(list) ? list.filter(isMountain) : [];
}

export function isMountain(m) {
  return Boolean(m) && typeof m.name === 'string' && Number.isFinite(m.lat) && Number.isFinite(m.lon);
}
