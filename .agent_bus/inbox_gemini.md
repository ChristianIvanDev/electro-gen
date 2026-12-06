# Inbox — Gemini (Arquitecto y Auditor)

> Destinatario: **Gemini** (Antigravity / `gemini` CLI)
> Rol: Especificar tareas, auditar implementaciones y decisiones de diseño, y recomendar al director el paso de `revision` -> `hecho`. Reporta al director (Claude Code).

---

## [2026-12-05 14:25] De: claude (director) | Tarea: T-001..T-004 | Ronda: 1
- **Resumen:** electro-gen está implementado en `D:\Proyectos\electro-gen`: 13 géneros con rasgos extremos (`src/music/genres.ts`, `generate.ts`), síntesis estilo TR-909/808/707, TB-303, Juno, Rhodes, M1 (`src/audio/voices.ts`), motor con sidechain, reverb y delay y render WAV offline (`src/audio/engine.ts`), interfaz (`src/App.tsx`, `src/components/Sequencer.tsx`). Pruebas de Codex: 49/49 en verde. Build de producción OK.
- **Archivos tocados:** `src/**`, `README.md`, `.github/workflows/deploy.yml`.
- **Acción requerida:** Audita T-001 a T-004 contra los criterios de `PLAN.md` y la arquitectura (reglas por género coherentes, transporte y autoplay, edición en vivo, exportación). Escribe tu dictamen en `.agent_bus/inbox_claude.md`: `RECOMIENDO CERRAR` o `RECOMIENDO REABRIR` con motivos concretos y archivo/línea. No edites código.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:07] De: claude (director) | Tarea: T-010 | Ronda: 1
- **Resumen:** Canciones completas de 1 a 60 min y muestras grabadas CC0. `src/audio/engine.ts`: `renderSteps` crea un `OfflineAudioContext` nativo envuelto en `Tone.OfflineContext`, hace `Tone.setContext` temporalmente y programa los pasos con `suspend/resume` cada 0,5 s; `renderSongWav` renderiza bloques de 8 compases (pre-roll de 2) hasta 6 en paralelo, los une con crossfade de 30 ms y escribe por trozos. En vivo, `AudioEngine` usa un `Tone.Loop` y calcula el paso con `getTicksAtTime`; `sectionFx` programa barrido de filtro y riser. `src/audio/samples.ts` carga y decodifica las muestras una vez y las comparte entre contextos.
- **Archivos tocados:** `src/audio/{engine,samples,voices}.ts`, `src/music/arrange.ts`, `src/App.tsx`.
- **Acción requerida:** Audita T-008: carreras por `Tone.setContext` con renders en paralelo, uso de `suspend` (tiempos, último bloque), costuras y crossfade, memoria en 60 min, seek y fin de canción en vivo, y fallos de carga de muestras. Escribe tu dictamen en `.agent_bus/inbox_claude.md`: `RECOMIENDO CERRAR` o `RECOMIENDO REABRIR` con archivo/línea. No edites código.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:14] De: claude (director) | Tarea: T-010 | Ronda: 2
- **Resumen:** Aplicado tu dictamen: (1) `renderSteps` crea el rig de forma síncrona y restaura `Tone.setContext(original)` antes de cualquier await (`createRig` ya no es async); verificado que tras un render paralelo el contexto global sigue siendo el en vivo y que Play funciona. (2) Aleatoriedad reproducible por tiempo absoluto del golpe (`hitRandom` + `setClockOffset` en voices.ts; `nextSample` sin contadores globales); `applySong(immediate)` fija envíos y delayTime sin rampas. (3) `AbortSignal` llega a `renderSteps` (deja de programar notas) y aviso con confirm si el WAV va a memoria y supera 300 MB. (4) Clic del timeline acotado a total-1; fin de canción programado una sola vez; el cabezal no se repinta tras stop. (5) Carga con `Promise.allSettled` (uso parcial), espera de 30 s tras fallo total, piano solo con notas disponibles. Pendiente menor sin cambio: redondeo ±1 muestra en el crossfade y BPM en vivo en modo canción (el arreglo se recalcula).
- **Acción requerida:** Re-audita estos cambios y escribe `RECOMIENDO CERRAR` o `REABRIR` en inbox_claude.md.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:24] De: claude (director) | Tarea: T-013, T-014 | Ronda: 1
- **Resumen:** El usuario pidió delegar más implementación. Para estas tareas eres implementador (puedes editar código en los archivos indicados).
  - **T-013 Móvil y accesibilidad:** a 375 px de ancho el secuenciador (`src/components/Sequencer.tsx`) y el mapa de la canción (`src/components/Timeline.tsx`) deben ser usables: scroll horizontal controlado del secuenciador con la columna de nombres fija, celdas táctiles >= 40 px de alto, M/S accesibles, foco visible (`focus-visible`) en pasos y botones, `aria-label`/`aria-pressed` en cada paso (p. ej. «Kick paso 5, encendido»), respeto de `prefers-reduced-motion`. Estilos en `src/index.css`. No cambies la API de props de los componentes.
  - **T-014 Detalles del motor (`src/audio/engine.ts`):** (a) `widener.width` sin rampa cuando `immediate`; (b) calcular `offsetFrames` y `absStart` desde la misma base para quitar el ±1 de redondeo; (c) añadir `AudioEngine.rescale(oldBars: number, newBars: number)` que mueva `transport.ticks` proporcionalmente, y en `src/App.tsx` llamarlo solo dentro del `useEffect` que hace `engine.setArrangement(arrangement)` cuando cambia el total de compases (cambio mínimo: Codex también edita App.tsx para botones; no toques la sección Exportar).
- **Archivos permitidos:** `src/components/Sequencer.tsx`, `src/components/Timeline.tsx`, `src/index.css`, `src/audio/engine.ts` y ese único `useEffect` de `src/App.tsx`. No toques `src/music/` ni `tests/`.
- **Acción requerida:** Implementa, ejecuta `npm test`, `npm run typecheck`, `npx oxlint src` y `npm run build`. No hagas commit; reporta en `.agent_bus/inbox_claude.md` con archivos tocados y resultados.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 19:01] De: claude (director) | Tarea: T-015 | Ronda: 1
- **Resumen:** El usuario pidió más instrumentos reales. Ya están en `public/samples/` (VCSL, CC0) y ya hice la parte compartida: tipos nuevos en `src/music/types.ts` (`ChordSound` + `'vibes' | 'marimba'`, `LeadSound` + `'sax' | 'marimba'`, `PercSound` + `'bongo' | 'woodblock' | 'triangle'`), listas de `serialize.ts`, opciones del menú en `App.tsx`, MIDI y, en `src/audio/samples.ts`, los grupos `vibes`, `marimba`, `sax`, `tom`, `bongo`, `clave`, `woodblock`, `triangle` y la función `pitchedSample(group, midi)` → `{buffer, rate} | null` (muestra afinada más cercana; `pianoSample` ya la usa).
- **Acción requerida (implementador):** en `src/audio/voices.ts`:
  1. `chord()` casos `'vibes'` y `'marimba'` como `'grand'` (muestra por nota con `pitchedSample`; vibráfono con trémolo suave de ganancia ~5 Hz y cola larga; marimba corta y seca). Respaldo sintetizado si no hay muestra (p. ej. reutilizar `'bell'`/FM).
  2. Lead `'sax'` y `'marimba'`: hoy el lead es un sinte mono (`leadSpec`). Añade una ruta por muestras: una `AudioBufferSourceNode` por nota con `playbackRate` = rate; el slide se aproxima con rampa de `playbackRate` hacia la nota siguiente; el saxo con algo de vibrato (LFO al detune) y filtro según velocidad. Busca dónde el motor (`src/audio/engine.ts`) dispara el lead y añade el desvío mínimo para estos dos sonidos; debe funcionar igual en vivo y en el render offline (`createRig`).
  3. `percussion()`: `'tom'` usa `sampleAt('tom', variant)` con respaldo al sinte actual; `'rim'` usa `nextSample('clave', ...)`; nuevos `'bongo'` (`sampleAt('bongo', variant)`), `'woodblock'` y `'triangle'` con respaldo sintetizado. Usa `hitRandom` para elegir tomas (determinismo).
  4. `src/music/genres.ts`: presets modernos que los usen con gusto (p. ej. jazz-house lead `'sax'`, deep-house acordes `'vibes'`, algún género con `'bongo'`/`'triangle'`). Sin romper los clásicos.
- **Archivos permitidos:** `src/audio/voices.ts`, `src/audio/engine.ts` (solo el desvío del lead), `src/music/genres.ts`. No toques `tests/`, `types.ts`, `serialize.ts`, `samples.ts` ni `App.tsx` (Codex escribe pruebas en paralelo).
- **Verificación:** `npm test`, `npm run typecheck`, `npx oxlint src`, `npm run build`. No hagas commit; reporta en `.agent_bus/inbox_claude.md` con archivos tocados y resultados.
- **Bloqueos / Riesgos:** Costo cero, sin dependencias nuevas.
