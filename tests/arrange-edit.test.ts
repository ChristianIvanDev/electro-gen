import { describe, expect, it } from 'vitest'
import {
  defaultLayers,
  duplicateSection,
  generateArrangement,
  moveSection,
  regenerateUnlocked,
  removeSection,
  resizeSection,
  setSectionKind,
  toggleSectionLock,
  type Arrangement,
} from '../src/music/arrange'
import { generateSong } from '../src/music/generate'

function sampleArrangement(): Arrangement {
  const song = generateSong('house', 42)
  return generateArrangement(song, 5)
}

describe('editable arrangement helpers', () => {
  it('moveSection swaps/moves sections immutably and ignores out-of-range indices', () => {
    const arr = sampleArrangement()
    const before = JSON.stringify(arr)
    const moved = moveSection(arr, 0, 2)

    expect(JSON.stringify(arr)).toBe(before)
    expect(moved.sections.length).toBe(arr.sections.length)
    expect(moved.sections[2]).toEqual(arr.sections[0])
    expect(moved.sections[0]).toEqual(arr.sections[1])
    expect(moveSection(arr, -1, 1)).toBe(arr)
    expect(moveSection(arr, 0, 99)).toBe(arr)
  })

  it('resizeSection snaps bars to multiples of 4 with a minimum of 4', () => {
    const arr = sampleArrangement()
    const resizedUp = resizeSection(arr, 1, 18)
    const resizedMin = resizeSection(arr, 1, 1)

    expect(resizedUp.sections[1].bars).toBe(20)
    expect(resizedMin.sections[1].bars).toBe(4)
  })

  it('duplicateSection inserts an independent copy immediately after index', () => {
    const arr = sampleArrangement()
    const dup = duplicateSection(arr, 1)

    expect(dup.sections.length).toBe(arr.sections.length + 1)
    expect(dup.sections[2]).toEqual(dup.sections[1])
    expect(dup.sections[2]).not.toBe(dup.sections[1])
  })

  it('removeSection removes a section but never leaves the arrangement empty', () => {
    const arr = sampleArrangement()
    const removed = removeSection(arr, 1)
    expect(removed.sections.length).toBe(arr.sections.length - 1)

    const single: Arrangement = { minutes: 1, sections: [arr.sections[0]] }
    expect(removeSection(single, 0).sections.length).toBe(1)
  })

  it('setSectionKind updates kind and recomputes deterministic default layers', () => {
    const arr = sampleArrangement()
    const updated = setSectionKind(arr, 0, 'drop')

    expect(updated.sections[0].kind).toBe('drop')
    expect(updated.sections[0].layers).toEqual(defaultLayers('drop'))
    expect(setSectionKind(arr, 0, 'break').sections[0].layers).toEqual(defaultLayers('break'))
  })

  it('regenerateUnlocked preserves locked sections and regenerates unlocked ones', () => {
    const songA = generateSong('techno', 100)
    const songB = generateSong('techno', 202)
    const base = setSectionKind(resizeSection(generateArrangement(songA, 5), 1, 12), 1, 'break')
    const lockedSet = new Set([1])

    const regen = regenerateUnlocked(songB, 5, base, lockedSet)
    expect(regen.sections[1].kind).toBe('break')
    expect(regen.sections[1].bars).toBe(12)
    expect(regen.sections[1].locked).toBe(true)
    expect(regen.sections[0].locked).toBe(false)

    // Also respects Section.locked when Set is omitted
    const withFlag = toggleSectionLock(base, 0)
    const regenFlag = regenerateUnlocked(songB, 5, withFlag)
    expect(regenFlag.sections[0].kind).toBe(withFlag.sections[0].kind)
    expect(regenFlag.sections[0].bars).toBe(withFlag.sections[0].bars)
    expect(regenFlag.sections[0].locked).toBe(true)
  })
})

describe('parseArrangement', () => {
  it('acepta un arreglo válido serializado y rechaza datos corruptos', async () => {
    const { parseArrangement, generateArrangement } = await import('../src/music/arrange')
    const { generateSong } = await import('../src/music/generate')
    const arr = generateArrangement(generateSong('house', 5), 4)
    expect(parseArrangement(JSON.parse(JSON.stringify(arr)))).toEqual(arr)
    expect(parseArrangement(null)).toBeNull()
    expect(parseArrangement({ minutes: 4 })).toBeNull()
    expect(parseArrangement({ sections: [{ kind: 'drop', bars: 5, layers: [], progression: [0] }] })).toBeNull()
    expect(parseArrangement({ sections: [{ kind: 'nope', bars: 8, layers: [], progression: [0] }] })).toBeNull()
    expect(parseArrangement({ sections: [{ kind: 'drop', bars: 8, layers: ['kick', 'bogus'], progression: [0, 3] }] })?.sections[0].layers).toEqual(['kick'])
  })
})
