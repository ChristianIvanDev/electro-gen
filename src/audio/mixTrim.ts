import type { GenreId } from '../music/types'

/**
 * Ajuste de nivel por género (dB) antes del maestro, medido con la paleta moderna (referencia
 * ~-12 dB RMS). Techno salía 2.6 dB por encima. UK garage, DnB y dubstep miden 2–3.6 dB menos,
 * pero no por falta de nivel: son ritmos dispersos con picos que ya tocan el techo; subirlos
 * solo añadiría compresión (medido: +3 dB de entrada → +0.2 dB RMS), así que no se tocan.
 */
export const MIX_TRIM_DB: Partial<Record<GenreId, number>> = {
  techno: -2,
}

export function mixTrimDb(genre: GenreId): number {
  return MIX_TRIM_DB[genre] ?? 0
}
