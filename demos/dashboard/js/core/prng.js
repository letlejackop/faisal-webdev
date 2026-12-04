/**
 * Deterministic pseudo-random number generator (Mulberry32).
 *
 * The demo dataset must look the same for every visitor, so we never call
 * Math.random() while generating it. A fixed seed always yields the same
 * sequence, which also makes the generator easy to unit-test.
 */
export function createRng(seed) {
  let a = seed >>> 0;

  /** @returns {number} float in [0, 1) */
  function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,

    /** Integer in [min, max] (both inclusive). */
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },

    /** Random element of a list. */
    pick(list) {
      return list[Math.floor(next() * list.length)];
    },

    /** True with probability p. */
    chance(p) {
      return next() < p;
    },

    /** Index chosen proportionally to the given weights. */
    weightedIndex(weights) {
      let total = 0;
      for (const w of weights) total += w;
      let r = next() * total;
      for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r < 0) return i;
      }
      return weights.length - 1;
    },
  };
}
