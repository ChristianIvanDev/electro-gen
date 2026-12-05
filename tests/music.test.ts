import { describe, expect, it } from 'vitest'
import { GENRES, GENRE_IDS } from '../src/music/genres'
import { arrangementBars, generateArrangement, sectionAt, sectionStarts, targetBars, variationPatterns } from '../src/music/arrange'
import { applyPalette, generateSong, isAudible } from '../src/music/generate'
import { songFromJson, songToJson, SongFormatError } from '../src/music/serialize'
import { chordIntervals, chordMidi, degreeToMidi } from '../src/music/theory'
import { TRACK_IDS, type GenreId, type Synth } from '../src/music/types'
import { encodeWav, interleave16, wavHeader } from '../src/music/wav'

const BPM_RANGES: Record<GenreId, [number, number]> = {
  house: [123, 126],
  'deep-house': [120, 123],
  'tech-house': [124, 127],
  acid: [128, 132],
  techno: [128, 134],
  minimal: [123, 127],
  trance: [136, 140],
  progressive: [122, 128],
  hardcore: [170, 180],
  'jazz-house': [118, 122],
  'drum-and-bass': [172, 176],
  'uk-garage': [130, 134],
  dubstep: [138, 142],
}

describe('generateSong', () => {
  it.each(GENRE_IDS)('%s keeps its BPM in the genre range across seeds', (genre) => {
    const [min, max] = BPM_RANGES[genre]

    for (let seed = 0; seed < 100; seed++) {
      const song = generateSong(genre, seed)
      expect(song.bpm, `${genre}, seed ${seed}`).toBeGreaterThanOrEqual(min)
      expect(song.bpm, `${genre}, seed ${seed}`).toBeLessThanOrEqual(max)
    }
  })

  it('returns the same song for the same genre and seed', () => {
    expect(generateSong('acid', 9173)).toEqual(generateSong('acid', 9173))
  })

  it('usually changes track patterns when the seed changes', () => {
    const patterns = Array.from({ length: 12 }, (_, seed) =>
      JSON.stringify(generateSong('house', seed + 100).tracks),
    )

    expect(new Set(patterns).size).toBeGreaterThanOrEqual(8)
  })

  it('uses extended chords and substantial swing for Jazz House', () => {
    for (let seed = 0; seed < 50; seed++) {
      const song = generateSong('jazz-house', seed)
      expect(song.chordSize).toBeGreaterThanOrEqual(4)
      expect(song.swing).toBeGreaterThan(0.2)
    }
  })

  it('keeps at least two bass accents and slides in Acid patterns', () => {
    for (let seed = 0; seed < 100; seed++) {
      const bass = generateSong('acid', seed).tracks.bass.steps
      expect(bass.filter((step) => step.on && step.accent).length, `accents, seed ${seed}`).toBeGreaterThanOrEqual(2)
      expect(bass.filter((step) => step.on && step.slide).length, `slides, seed ${seed}`).toBeGreaterThanOrEqual(2)
    }
  })

  it('fills all 12 off-kick sixteenths with bass in Trance and uses strong sidechain', () => {
    const offKickSteps = [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]

    for (let seed = 0; seed < 50; seed++) {
      const song = generateSong('trance', seed)
      expect(offKickSteps.every((step) => song.tracks.bass.steps[step].on), `seed ${seed}`).toBe(true)
      expect(song.synth.sidechain).toBeGreaterThanOrEqual(0.6)
    }
  })

  it('uses a snare on beats 2 and 4 without a four-on-the-floor kick in Drum & Bass', () => {
    for (let seed = 0; seed < 50; seed++) {
      const song = generateSong('drum-and-bass', seed)
      expect(song.synth.clapSound, `snare, seed ${seed}`).toBe('snare')
      expect(song.tracks.clap.steps[4].on, `snare on step 4, seed ${seed}`).toBe(true)
      expect(song.tracks.clap.steps[12].on, `snare on step 12, seed ${seed}`).toBe(true)
      expect(song.tracks.kick.steps[4].on, `no kick on step 4, seed ${seed}`).toBe(false)
      expect(song.tracks.kick.steps[12].on, `no kick on step 12, seed ${seed}`).toBe(false)
    }
  })

  it('uses a swung two-step kick pattern in UK Garage', () => {
    for (let seed = 0; seed < 50; seed++) {
      const song = generateSong('uk-garage', seed)
      expect(song.tracks.kick.steps[4].on, `step 4, seed ${seed}`).toBe(false)
      expect(song.tracks.kick.steps[12].on, `step 12, seed ${seed}`).toBe(false)
      expect(song.swing, `swing, seed ${seed}`).toBeGreaterThanOrEqual(0.3)
    }
  })

  it('keeps the Dubstep snare exclusively on step 8', () => {
    for (let seed = 0; seed < 50; seed++) {
      const clapHits = generateSong('dubstep', seed).tracks.clap.steps
        .flatMap((step, index) => (step.on ? [index] : []))
      expect(clapHits, `seed ${seed}`).toEqual([8])
    }
  })

  it('uses the gabber kit and heavy kick drive for Hardcore', () => {
    for (let seed = 0; seed < 50; seed++) {
      const song = generateSong('hardcore', seed)
      expect(song.synth.drumKit, `drum kit, seed ${seed}`).toBe('gabber')
      expect(song.synth.kickDrive, `kick drive, seed ${seed}`).toBeGreaterThanOrEqual(0.85)
    }
  })
})

describe('music theory', () => {
  it('builds a minor seventh chord with the expected intervals', () => {
    expect(chordIntervals(chordMidi(60, 'minor', 0, 4))).toEqual([0, 3, 7, 10])
  })

  it('builds a minor ninth chord with the expected intervals', () => {
    expect(chordIntervals(chordMidi(60, 'minor', 0, 5))).toEqual([0, 3, 7, 10, 14])
  })

  it('maps negative degrees and degrees above the scale into the right octaves', () => {
    expect(degreeToMidi(60, 'minor', -1)).toBe(58)
    expect(degreeToMidi(60, 'minor', 7)).toBe(72)
    expect(degreeToMidi(60, 'minor', 8)).toBe(74)
  })
})

describe('isAudible', () => {
  it('silences a muted track when no track is soloed', () => {
    const song = generateSong('house', 11)
    song.tracks.bass.muted = true

    expect(isAudible(song, 'bass')).toBe(false)
    expect(isAudible(song, 'kick')).toBe(true)
  })

  it('soloing one track silences every other track, including percussion', () => {
    const song = generateSong('techno', 12)
    song.tracks.chords.solo = true

    expect(isAudible(song, 'chords')).toBe(true)
    for (const id of TRACK_IDS.filter((trackId) => trackId !== 'chords')) {
      expect(isAudible(song, id), id).toBe(false)
    }
  })
})

describe('song JSON', () => {
  it.each(GENRE_IDS)('round-trips a generated %s song without losing data', (genre) => {
    const song = generateSong(genre, 2025)

    expect(songFromJson(songToJson(song))).toEqual(song)
  })

  it.each(['not-json', '{"version":'])(
    'throws SongFormatError for malformed JSON (%s)',
    (input) => {
      expect(() => songFromJson(input)).toThrow(SongFormatError)
    },
  )

  it.each([
    ['genre', 'toString'],
    ['scale', 'constructor'],
  ])('rejects an unknown %s instead of accepting an inherited object key', (field, value) => {
    const data = JSON.parse(songToJson(generateSong('house', 3))) as Record<string, unknown>
    data[field] = value

    expect(() => songFromJson(JSON.stringify(data))).toThrow(SongFormatError)
  })

  it('loads a legacy song without perc or newer synth fields using genre defaults', () => {
    const legacy = JSON.parse(songToJson(generateSong('drum-and-bass', 204))) as {
      tracks: Record<string, unknown>
      synth: Record<string, unknown>
    }
    delete legacy.tracks.perc
    for (const key of [
      'kickTune', 'kickDecay', 'drumKit', 'clapSound', 'percSound', 'bassSound',
      'chordSound', 'leadSound', 'chordGate', 'reverb', 'delay', 'sidechain',
    ]) {
      delete legacy.synth[key]
    }

    const song = songFromJson(JSON.stringify(legacy))
    const defaults = GENRES['drum-and-bass'].synth

    expect(song.tracks.perc.steps).toEqual(
      Array.from({ length: 16 }, () => ({ on: false, accent: false, slide: false, degree: 0 })),
    )
    expect(song.tracks.perc.muted).toBe(false)
    expect(song.tracks.perc.solo).toBe(false)
    expect(song.tracks.perc.volume).toBe(0)
    expect(song.synth.kickTune).toBe(defaults.kickTune)
    expect(song.synth.kickDecay).toBe(defaults.kickDecay)
    expect(song.synth.drumKit).toBe(defaults.drumKit)
    expect(song.synth.clapSound).toBe(defaults.clapSound)
    expect(song.synth.percSound).toBe(defaults.percSound)
    expect(song.synth.bassSound).toBe(defaults.bassSound)
    expect(song.synth.chordSound).toBe(defaults.chordSound)
    expect(song.synth.leadSound).toBe(defaults.leadSound)
    expect(song.synth.chordGate).toBe(defaults.chordGate)
    expect(song.synth.reverb).toBe(defaults.reverb)
    expect(song.synth.delay).toBe(defaults.delay)
    expect(song.synth.sidechain).toBe(defaults.sidechain)
  })

  it('falls back to the genre preset for invalid drum kit and bass sound values', () => {
    const data = JSON.parse(songToJson(generateSong('hardcore', 205))) as {
      synth: Record<string, unknown>
    }
    data.synth.drumKit = 'not-a-kit'
    data.synth.bassSound = 'not-a-bass'

    const song = songFromJson(JSON.stringify(data))
    const defaults = GENRES.hardcore.synth
    expect(song.synth.drumKit).toBe(defaults.drumKit)
    expect(song.synth.bassSound).toBe(defaults.bassSound)
  })

  it('clamps numeric values that exceed supported ranges', () => {
    const data = JSON.parse(songToJson(generateSong('house', 4))) as {
      bpm: number
      swing: number
      root: number
      synth: { cutoff: number; resonance: number; kickDrive: number }
      tracks: Record<string, { volume: number }>
    }
    data.bpm = 999
    data.swing = -0.5
    data.root = 100
    data.synth.cutoff = 1
    data.synth.resonance = 50
    data.synth.kickDrive = 2
    data.tracks.kick.volume = -100

    const song = songFromJson(JSON.stringify(data))
    expect(song.bpm).toBe(220)
    expect(song.swing).toBe(0)
    expect(song.root).toBe(72)
    expect(song.synth.cutoff).toBe(60)
    expect(song.synth.resonance).toBe(30)
    expect(song.synth.kickDrive).toBe(1)
    expect(song.tracks.kick.volume).toBe(-40)
  })
})

describe('encodeWav', () => {
  it('writes a valid stereo RIFF/WAVE PCM header and expected data size', () => {
    const buffer = encodeWav([new Float32Array([0, 0.5]), new Float32Array([0, -0.5])], 48_000)
    const view = new DataView(buffer)
    const text = (start: number, length: number) =>
      String.fromCharCode(...new Uint8Array(buffer, start, length))

    expect(text(0, 4)).toBe('RIFF')
    expect(text(8, 4)).toBe('WAVE')
    expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(2)
    expect(view.getUint32(24, true)).toBe(48_000)
    expect(view.getUint32(40, true)).toBe(2 * 2 * 2)
    expect(buffer.byteLength).toBe(44 + 2 * 2 * 2)
  })

  it('clips samples outside [-1, 1] to signed 16-bit PCM limits', () => {
    const buffer = encodeWav([new Float32Array([-2, 2])], 44_100)
    const view = new DataView(buffer)

    expect(view.getInt16(44, true)).toBe(-32_768)
    expect(view.getInt16(46, true)).toBe(32_767)
  })
})

describe('generateArrangement', () => {
  const durations = [1, 2, 3, 5, 10, 30, 60]

  it.each(GENRE_IDS)('%s reaches the target bars for 1–60 minute requests', (genre) => {
    for (const minutes of durations) {
      const song = generateSong(genre, 30_000 + minutes)
      const arrangement = generateArrangement(song, minutes)
      const expectedBars = targetBars(song.bpm, minutes)

      expect(arrangement.minutes, `${genre}, ${minutes} min`).toBe(minutes)
      expect(arrangementBars(arrangement), `${genre}, ${minutes} min`).toBe(expectedBars)
      for (const section of arrangement.sections) {
        expect(section.bars, `${genre}, ${minutes} min, ${section.kind}`).toBeGreaterThanOrEqual(4)
        expect(section.bars % 4, `${genre}, ${minutes} min, ${section.kind}`).toBe(0)
      }
    }
  })

  it.each(GENRE_IDS)('%s starts and ends correctly and keeps transition order', (genre) => {
    for (const minutes of durations) {
      const arrangement = generateArrangement(generateSong(genre, 40_000 + minutes), minutes)
      const kinds = arrangement.sections.map((section) => section.kind)

      expect(kinds[0], `${genre}, ${minutes} min`).toBe('intro')
      expect(kinds.at(-1), `${genre}, ${minutes} min`).toBe('outro')
      kinds.forEach((kind, index) => {
        if (kind === 'drop') {
          expect(['build', 'intro'], `${genre}, ${minutes} min drop at ${index}`).toContain(kinds[index - 1])
        }
        if (kind === 'break') {
          expect(['build', 'drop'], `${genre}, ${minutes} min break at ${index}`).toContain(kinds[index + 1])
        }
      })
    }
  })

  it('is deterministic for the same song and requested duration', () => {
    const song = generateSong('progressive', 8812)
    expect(generateArrangement(song, 30)).toEqual(generateArrangement(song, 30))
  })

  it('looks up sections correctly at their start, end, and outside the arrangement', () => {
    const arrangement = generateArrangement(generateSong('techno', 91), 10)
    const starts = sectionStarts(arrangement)
    const totalBars = arrangementBars(arrangement)

    for (const [index, position] of starts.entries()) {
      expect(sectionAt(starts, position.startBar)).toEqual(position)
      expect(sectionAt(starts, position.startBar + position.section.bars - 1)).toEqual(position)
      const next = starts[index + 1]
      if (next) expect(sectionAt(starts, next.startBar)).toEqual(next)
    }
    expect(sectionAt(starts, -1)).toBeNull()
    expect(sectionAt(starts, totalBars)).toBeNull()
    expect(sectionAt([], 0)).toBeNull()
  })

  it('variation zero preserves every user-edited track step', () => {
    const song = generateSong('house', 92)
    song.tracks.kick.steps[1] = { on: true, accent: true, slide: false, degree: 7 }
    song.tracks.perc.steps[15] = { on: true, accent: false, slide: false, degree: 2 }

    const patterns = variationPatterns(song, 0)
    for (const id of TRACK_IDS) {
      expect(patterns[id], id).toEqual(song.tracks[id].steps)
    }
  })
})

describe('applyPalette', () => {
  it('changes palette keys only and leaves the input song untouched', () => {
    const song = generateSong('house', 1337)
    const before = structuredClone(song)
    const classic = applyPalette(song, 'classic')
    const paletteKeys: (keyof Synth)[] = [
      'era', 'drumKit', 'clapSound', 'percSound', 'bassSound', 'chordSound', 'leadSound', 'chordGate',
    ]

    expect(song).toEqual(before)
    expect(classic).not.toBe(song)
    expect(classic.tracks).toEqual(before.tracks)
    expect(classic.synth.era).toBe('classic')
    for (const key of paletteKeys) {
      expect(classic.synth[key], key).toEqual(GENRES.house.classic[key])
    }
    for (const key of Object.keys(before.synth) as (keyof Synth)[]) {
      if (!paletteKeys.includes(key)) expect(classic.synth[key], key).toEqual(before.synth[key])
    }
  })
})

describe('streaming WAV helpers', () => {
  it('creates a 44-byte PCM header with the requested frame and channel sizes', () => {
    const header = wavHeader(3, 2, 44_100)
    const view = new DataView(header)
    const text = (start: number, length: number) =>
      String.fromCharCode(...new Uint8Array(header, start, length))

    expect(header.byteLength).toBe(44)
    expect(text(0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + 3 * 2 * 2)
    expect(text(8, 4)).toBe('WAVE')
    expect(text(12, 4)).toBe('fmt ')
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(2)
    expect(view.getUint32(24, true)).toBe(44_100)
    expect(view.getUint32(28, true)).toBe(44_100 * 4)
    expect(view.getUint16(32, true)).toBe(4)
    expect(text(36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(3 * 2 * 2)
  })

  it('interleaves channels frame by frame and clips PCM samples to [-1, 1]', () => {
    const left = new Float32Array([-2, -0.5, 2])
    const right = new Float32Array([2, 0.5, -2])

    expect(Array.from(interleave16([left, right]))).toEqual([-32_768, 32_767, -16_384, 16_383, 32_767, -32_768])
    expect(Array.from(interleave16([left, right], 1, 3))).toEqual([-16_384, 16_383, 32_767, -32_768])
  })
})