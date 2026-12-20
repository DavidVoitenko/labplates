/** Integer bit-mix hash in [0, 1), identical across JS engines. */
export function hash1(index: number): number {
  let h = (Math.imul(Math.floor(index), 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function hash2(x: number, y: number): number {
  const n = Math.imul(Math.floor(x), 374761393) + Math.imul(Math.floor(y), 668265263);
  return hash1(n);
}

/** Deterministic Mulberry32 generator returning values in [0, 1). */
export function createRng(seed: number): () => number {
  let state = (seed | 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngRange(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}
