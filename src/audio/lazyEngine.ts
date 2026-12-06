import { sectionStarts, type Arrangement } from '../music/arrange'
import { STEPS, type Song } from '../music/types'
import type { AudioEngine } from './engine'

/** Carga diferida del motor: Tone.js (~400 kB) solo se descarga al primer Play o exportación. */
export const loadAudio = () => import('./engine')

/**
 * Misma API que `AudioEngine`, pero sin cargar Tone.js hasta que hace falta sonar.
 * Guarda el estado (canción, arreglo, posición, filtro, callbacks) y lo aplica al motor real.
 */
export class LazyEngine {
  private real: AudioEngine | null = null
  private loading: Promise<AudioEngine> | null = null
  private song: Song
  private arrangement: Arrangement | null = null
  private onEnd: (() => void) | null = null
  private onQueue: ((index: number | null) => void) | null = null
  private filter = 0
  private pendingBar = 0
  private readonly onStep: (index: number) => void

  constructor(song: Song, onStep: (index: number) => void) {
    this.song = song
    this.onStep = onStep
  }

  private ensure(): Promise<AudioEngine> {
    if (this.real) return Promise.resolve(this.real)
    if (!this.loading) {
      this.loading = loadAudio().then(({ AudioEngine }) => {
        const engine = new AudioEngine(this.song, this.onStep)
        engine.setArrangement(this.arrangement)
        engine.setOnEnd(this.onEnd)
        engine.setOnQueueChange(this.onQueue)
        if (this.filter !== 0) engine.setPerformFilter(this.filter)
        if (this.pendingBar > 0) engine.seek(this.pendingBar)
        this.real = engine
        return engine
      })
      this.loading.catch(() => (this.loading = null))
    }
    return this.loading
  }

  update(song: Song) {
    this.song = song
    this.real?.update(song)
  }
  setOnEnd(fn: (() => void) | null) {
    this.onEnd = fn
    this.real?.setOnEnd(fn)
  }
  setOnQueueChange(fn: ((index: number | null) => void) | null) {
    this.onQueue = fn
    this.real?.setOnQueueChange(fn)
  }
  setArrangement(arr: Arrangement | null) {
    this.arrangement = arr
    if (!arr) this.pendingBar = 0
    this.real?.setArrangement(arr)
  }
  queueSection(index: number, quantize: 'bar' | 'phrase' = 'bar') {
    if (this.real) return this.real.queueSection(index, quantize)
    // Parado y sin motor: igual que el motor real, salta al inicio de esa sección.
    const start = this.arrangement ? sectionStarts(this.arrangement)[index] : undefined
    if (!start) return
    this.pendingBar = start.startBar
    this.onStep(start.startBar * STEPS)
  }
  cancelQueue() {
    this.real?.cancelQueue()
  }
  setPerformFilter(x: number) {
    this.filter = x
    this.real?.setPerformFilter(x)
  }
  async startRecording() {
    return (await this.ensure()).startRecording()
  }
  stopRecording(): Promise<Blob> {
    return this.real ? this.real.stopRecording() : Promise.reject(new Error('No hay grabación activa.'))
  }
  seek(bar: number) {
    if (this.real) return this.real.seek(bar)
    this.pendingBar = Math.max(0, Math.round(bar))
  }
  rescale(oldBars: number, newBars: number) {
    if (this.real) return this.real.rescale(oldBars, newBars)
    if (oldBars > 0 && newBars > 0) this.pendingBar = Math.min(newBars - 1, Math.round((this.pendingBar / oldBars) * newBars))
  }
  async play() {
    return (await this.ensure()).play()
  }
  pause() {
    this.real?.pause()
  }
  stop() {
    this.pendingBar = 0
    this.real?.stop()
  }
  dispose() {
    // Sin «candado» de desechado: como el motor real, sigue usable tras dispose (StrictMode
    // desmonta y vuelve a montar en desarrollo).
    this.real?.dispose()
  }
}
