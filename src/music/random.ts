/** Generador pseudoaleatorio con semilla (mulberry32): misma semilla, misma canción. */
export function createRng(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    /** true con probabilidad p. */
    chance: (p: number) => next() < p,
    /** Entero en [min, max]. */
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T,>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
  }
}

export type Rng = ReturnType<typeof createRng>

export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31)
}
