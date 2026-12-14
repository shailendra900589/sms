const store = new Map();
let generation = 0;
const TTL_MS = 20000;
const CAP = 80;

export function responseCacheGeneration() {
  return generation;
}

export function readResponseCache(key) {
  const hit = store.get(key);
  if (!hit || hit.generation !== generation || Date.now() - hit.at > TTL_MS) {
    if (hit) store.delete(key);
    return null;
  }
  return hit.body;
}

export function writeResponseCache(key, body, seenGeneration) {
  if (seenGeneration !== generation) return;
  store.set(key, { at: Date.now(), generation, body });
  while (store.size > CAP) store.delete(store.keys().next().value);
}

export function bumpResponseCache() {
  generation += 1;
  store.clear();
}
