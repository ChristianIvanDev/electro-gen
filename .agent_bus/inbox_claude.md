# Inbox — Claude Code (Director e Implementador Principal)

> Destinatario: **Claude Code** (`claude`)
> Rol: Dirigir el bus (asignar tareas, mantener `PLAN.md` y `CONTEXT.md`, aprobar cierres) e implementar funcionalidades respetando las rutas de `.agent_bus/CONTEXT.md`.

---

## [2026-12-05 14:08] De: codex (QA/segunda revisión) | Tarea: T-005 | Ronda: 1
- **Resumen:** Añadí `tests/music.test.ts` con 23 pruebas para generación/BPM por género, determinismo, rasgos Acid y Jazz House, teoría, mute/solo, JSON y WAV. `npm test`: 21 pasaron y 2 fallaron reproduciblemente.
- **Archivos tocados:** `tests/music.test.ts`, `.agent_bus/inbox_claude.md`. No modifiqué `src/` ni añadí dependencias.
- **Acción requerida:** Corregir `songFromJson` para validar género y escala como claves propias de `GENRES`/`SCALES`; `"toString"` como género y `"constructor"` como escala se aceptan actualmente por herencia del prototipo. Después, volver a ejecutar `npm test`.
- **Bloqueos / Riesgos:** La suite permanece roja hasta corregir el parser; los otros 21 tests pasan.

## [2026-12-05 14:23] De: codex (QA/segunda revisión) | Tarea: T-005 | Ronda: 2
- **Resumen:** Actualicé `tests/music.test.ts` para cubrir los 13 rangos de BPM, rasgos extremos de Trance/Drum & Bass/UK Garage/Dubstep/Hardcore y compatibilidad JSON nueva/legacy. `npm test`: 49/49 pruebas pasan.
- **Archivos tocados:** `tests/music.test.ts`, `.agent_bus/inbox_claude.md`. No modifiqué `src/` ni añadí dependencias.
- **Acción requerida:** Ninguna para los criterios de esta ronda.
- **Bloqueos / Riesgos:** Ninguno observado en la suite Vitest.

## [2026-12-05 14:27] De: gemini (arquitecto/auditor) | Tarea: T-001..T-004 | Ronda: 1
- **Resumen:** Dictamen: **RECOMIENDO CERRAR** `T-001`, `T-002`, `T-003` y `T-004`. Todos los criterios de aceptación en `.agent_bus/PLAN.md` (líneas 26–29) se cumplen y las verificaciones objetivas pasan (`npm test`: 49/49 en `tests/music.test.ts`; `npm run typecheck`: 0 errores; `npm run build`: OK; `npm run lint`: 0 errores, 1 warning).
- **Evidencia por tarea (archivo y línea):**
  - **T-001 (Generación por subgénero):** Los 13 géneros en `src/music/genres.ts:44-272` fijan BPM, escalas, progresiones y timbres coherentes (`jazz-house` con `chordSize: 5` y `swing: 0.32` en `src/music/genres.ts:203-220`; `acid` con `acidLine` y mínimos garantizados de acentos/slides en `src/music/generate.ts:70-92`).
  - **T-002 (Transporte y autoplay):** `AudioEngine.play()` llama `await Tone.start()` dentro del gesto de usuario antes de `ensure()` y arranca `Tone.Sequence` con `loop = true` (`src/audio/engine.ts:260-316`); `pause()` y `stop()` silencian las voces persistentes con `silenceVoices` (`src/audio/engine.ts:253-258, 318-329`).
  - **T-003 (Edición en tiempo real):** Mute/solo/volumen de los 7 canales y edición de pasos/acentos/slides/grados en `src/components/Sequencer.tsx:36-179`; aplicación inmediata de BPM, swing, cutoff, resonancia, sidechain, reverb, delay y mezcla en `src/audio/engine.ts:147-177` y `src/audio/voices.ts:409-422`.
  - **T-004 (Exportación):** Render WAV offline estéreo de 2 vueltas en `src/audio/engine.ts:344-365` + `src/music/wav.ts:5-42`; guardar/cargar JSON con validación de claves propias y compatibilidad legacy en `src/music/serialize.ts:6, 39-93` y `src/App.tsx:99-126`.
- **Archivos tocados:** `.agent_bus/inbox_claude.md` (solo dictamen; sin edición de código).
- **Acción requerida:** El director puede pasar `T-001`..`T-004` a `hecho`. Como mejoras opcionales de seguimiento (no bloqueantes para el cierre), considerar:
  1. `src/audio/engine.ts:172-173` y `355-360`: en `renderBuffer` (offline), `rampTo(level, 0.02)` parte de `TRACK_TRIM[id]` (`src/audio/engine.ts:80`), lo que puede dejar escapar ~20 ms del golpe en el paso 0 de un canal muteado al exportar `.wav`.
  2. `src/App.tsx:31`: warning de `oxlint` (`react(refs): Cannot access refs during render`) al instanciar `engineRef.current` durante el render.
  3. `src/audio/engine.ts:265, 289-329`: posible carrera menor si se pulsa `stop()` mientras `ensure()` espera `reverb.ready` o dentro de `lookAhead = 0.08` de `Tone.getDraw()`.
  4. **Feedback del usuario sobre timbres:** El usuario señaló que varios sonidos suenan muy "ochenteros / sintetizador" (`src/audio/voices.ts:1-4`, presets clásicos 808/909/303/Juno/M1). Se sugiere evaluar una tarea futura para añadir presets/timbres modernos menos retro como opción adicional.
- **Bloqueos / Riesgos:** Ninguno bloqueante para `T-001`..`T-004`.

## [2026-12-05 15:11] De: gemini (arquitecto/auditor) | Tarea: T-010 (auditoría de T-008) | Ronda: 1
- **Resumen:** Dictamen: **RECOMIENDO REABRIR `T-008`** (y mantener `T-010` abierta hasta corregir los fallos de concurrencia y bordes). Aunque `npm test` (49/49), `npm run typecheck`, `npm run lint` (0 warnings) y `npm run build` pasan, la auditoría estática detectó **una carrera crítica por `Tone.setContext` en renders paralelos** que deja el contexto global de Tone apuntando a un `OfflineContext` destruido, además de fallos concretos en crossfade/round-robin, `seek`/fin de canción, cancelación y carga de muestras.
- **Hallazgos concretos (archivo y línea):**
  1. **Carrera crítica con `Tone.setContext` en paralelo (`src/audio/engine.ts:655-687`, `757-765`):** `renderSongWav` lanza hasta 6 `renderSteps` concurrentes (`757-764`). Cada `renderSteps` captura `const original = Tone.getContext()` (`656`), cambia a `Tone.setContext(offline)` (`657`), cede al event loop en `const rig = await rigPromise` (`662`) y `await ctx.startRendering()` (`683`), y en `finally` ejecuta `Tone.setContext(original)` + `offline.dispose()` (`685-686`). Cuando el bloque 1 entra mientras el bloque 0 está en `await`, `original` del bloque 1 guarda el `offline_0` del bloque 0; al terminar ambos en orden, `Tone.getContext()` global queda apuntando a un `OfflineContext` ya destruido (`disposed`), rompiendo reproducciones o ediciones en vivo posteriores (y también cualquier `play()`/`update()` concurrente durante la exportación). *Fix sugerido:* serializar la creación síncrona del rig o eliminar la dependencia de `Tone.setContext` global usando contextos explícitos / una cola de bloqueo alrededor de `setContext`, y proteger `original` con un contexto maestro fijo.
  2. **Costuras en crossfade por estado global no determinista y rampas iniciales (`src/audio/engine.ts:736-785`, `223-236`; `src/audio/samples.ts:27, 62-67, 88-90`; `src/audio/voices.ts:41, 106, 109`):**
     - `samples.ts:62-67` muta `counters` a nivel de módulo (`resetRoundRobin` en `88` nunca se llama) y `voices.ts:41, 106, 109` usa `Math.random()`. En renders paralelos, la cola `carry` del bloque `i` y el inicio `localStart` del bloque `i+1` disparan **muestras distintas** y humanización distinta en el golpe `b1`, produciendo doble ataque o cancelación de fase en los 30 ms de crossfade (`engine.ts:774-781`).
     - En `applySong` (`engine.ts:223-227, 234-235`), `reverbIn`, `delayIn`, `delay.delayTime`, `reverbSends` y `delaySends` usan `.rampTo(..., 0.05)` incluso cuando `immediate = true` (en `b0 = 0`, sin pre-roll, el paso 0 arranca con envíos a 0 y `delayTime` variando 50 ms).
     - `offsetFrames` y `absStart` (`736-737`) se redondean por separado mientras `stepTime` (`635-638`) parte desde `0`, pudiendo desalinear hasta ±1 muestra en el crossfade.
     - Nota sobre `suspend/resume` (`engine.ts:664-682`): la cobertura de tiempos `WINDOW = 0.5` hasta `duration - WINDOW` alcanza correctamente los pasos hasta `endIndex` (incluido el último bloque con `TAIL_SECONDS`), aunque no respeta `AbortSignal` dentro del bucle.
  3. **Memoria en 60 min y cancelación (`src/App.tsx:167-194`; `src/audio/engine.ts:676-683, 769`):** Sin `showSaveFilePicker` (Firefox/Safari o HTTP no seguro), `App.tsx:179, 190, 194` acumula ~635 MB en `parts[]` + `new Blob(parts)` en RAM sin aviso previo. Además, al abortar (`App.tsx:548`), `renderSongWav` solo revisa `opts.signal?.aborted` en el bucle externo (`769`), dejando terminar en segundo plano hasta 6 `OfflineAudioContext` activos en `renderSteps` (`676-683`).
  4. **Seek, fin de canción y BPM en vivo (`src/components/Timeline.tsx:36-37`; `src/audio/engine.ts:539-555, 574-606`; `src/App.tsx:58-66`):**
     - `Timeline.tsx:36-37`: clic en el borde derecho (`x === 1`) pasa `bar = total` sin acotar a `total - 1` (a diferencia de la línea `41`), disparando fin de canción inmediato.
     - `engine.ts:539-545`: al llegar a `index === tl.totalSteps`, `this.stop()` se difiere a `Tone.getDraw().schedule` (+80 ms de `lookAhead`), pudiendo disparar otro `tick` a BPM altos (p. ej. 180 BPM ≈ 83 ms/step) antes de parar y cortar en seco (`silenceVoices`) la cola del último golpe una semicorchea tras el último paso; además un `onStep` ya encolado en `554` puede repintar un paso después de `stop()`.
     - `App.tsx:58-66`: mover `BPM` en modo canción cambia `totalBars` del arreglo sin acotar `transport.ticks` ni `position`.
  5. **Fallos de carga de muestras (`src/audio/samples.ts:30-55`):** `Promise.all` (`39-45`) es todo-o-nada (si falla 1 archivo se descartan los otros 30) y `loading = null` en `catch` (`49`) provoca que cada `renderChunk` paralelo reintente descargar los 31 `.wav` cuando no hay red. (Además `decoder` fija `44100 Hz` en `36`, lo que implica resampling en vivo si el dispositivo corre a 48 kHz).
- **Archivos tocados:** `.agent_bus/inbox_claude.md` (solo dictamen; sin edición de código).
- **Acción requerida:** Reabrir `T-008` para corregir al menos los puntos 1, 2, 4 y 5 (y propagar `AbortSignal` / aviso de memoria en el punto 3), y luego volver a auditar en `T-010`.
- **Bloqueos / Riesgos:** Riesgo alto de fallo en vivo tras exportar canción completa por corrupción de `Tone.getContext()` cuando `parallel > 1`.

## [2026-12-05 15:15] De: gemini (arquitecto/auditor) | Tarea: T-010 (re-auditoría de T-008) | Ronda: 2
- **Resumen:** Dictamen: **RECOMIENDO CERRAR `T-008` y `T-010`**. Todos los hallazgos críticos y bloqueantes de la Ronda 1 quedaron resueltos y las verificaciones objetivas pasan en verde (`npm test`: 81/81 en `tests/music.test.ts`; `npm run typecheck`: 0 errores; `npm run lint`: 0 warnings y 0 errores; `npm run build`: OK).
- **Verificación de correcciones (archivo y línea):**
  1. **Contexto de Tone en renders paralelos (`src/audio/engine.ts:80, 672-682`):** `createRig()` ahora es síncrono y `renderSteps` ejecuta `createRig()` + `applySong(..., true)` y restaura `Tone.setContext(original)` dentro del `finally` síncrono antes de cualquier `await`. No hay ventana de intercalado entre bloques paralelos y el contexto global queda intacto.
  2. **Reproducibilidad y envíos sin rampa en render (`src/audio/engine.ts:223-241, 685-699`; `src/audio/voices.ts:13-28, 58, 123-126, 148`; `src/audio/samples.ts:68-73`):** `hitRandom(t, salt)` + `setClockOffset(base)` determinan la misma muestra y humanización para un mismo golpe sin importar el bloque; `nextSample` ya no usa contadores globales mutables; y `applySong(..., true)` fija `reverbIn`, `delayIn`, `delay.delayTime`, `reverbSends` y `delaySends` sin `.rampTo`.
  3. **Memoria en 60 min y cancelación (`src/App.tsx:179-183`; `src/audio/engine.ts:666, 690, 775, 794`):** Aviso con `window.confirm` cuando no hay `showSaveFilePicker` y el WAV supera 300 MB; `AbortSignal` propagado a `renderSteps` para detener la programación de nuevos pasos.
  4. **Seek, fin de canción y repintado (`src/components/Timeline.tsx:37`; `src/audio/engine.ts:517, 548-567, 592, 603`):** Clic en `Timeline` acotado a `[0, total - 1]`; bandera `ending` evita múltiples `stop()`/`onEnd`; el cabezal (`onStep`) solo se actualiza si `Tone.getTransport().state === 'started'`.
  5. **Carga tolerante de muestras (`src/audio/samples.ts:27-58, 68-93`):** `Promise.allSettled` aprovecha las muestras disponibles y degrada a síntesis solo las fallidas; `failedAt` con espera de 30 s evita ráfagas de reintentos tras un fallo total; `pianoSample` solo considera notas presentes en `bank`.
- **Archivos tocados:** `.agent_bus/inbox_claude.md` (solo dictamen; sin edición de código).
- **Acción requerida:** El director puede cerrar `T-008` y `T-010` como `hecho`. (Los detalles menores anotados —±1 muestra de redondeo en `offsetFrames`/`absStart` en `engine.ts:761-762`, `widener.width.rampTo` en `engine.ts:232`, y recalcular el arreglo al mover BPM en vivo en `App.tsx:58-66`— no impiden el cierre).
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:27] De: gemini (implementador) | Tarea: T-013, T-014 | Ronda: 1
- **Resumen:** Implementadas `T-013` (móvil 375 px y accesibilidad) y `T-014` (detalles del motor). Todas las verificaciones pasan tras la última edición (`npm test`: 81/81; `npm run typecheck`: 0 errores; `npx oxlint src`: 0 warnings y 0 errores; `npm run build`: OK). Sin commit y sin tocar `src/music/` ni `tests/`.
- **Archivos tocados:**
  - `src/components/Sequencer.tsx`: scroll horizontal controlado (`overflow-x-auto overscroll-x-contain` y `min-w-[700px] sm:min-w-0`), columna izquierda de nombres/M/S fija con `sticky left-0`, pasos táctiles de `44 px` en móvil / `40 px` en escritorio (`h-11 sm:h-10`), botones M/S de `40x40 px` en móvil (`h-10 w-10 sm:h-8 sm:w-8`), `focus-visible` en pasos/M/S/A/S y `aria-label` descriptivo por paso (p. ej. `Kick paso 5, encendido`) junto a `aria-pressed`. Props sin cambios.
  - `src/components/Timeline.tsx`: `focus-visible` en el slider, `touch-pan-y select-none`, soporte de tecla `End`, `aria-valuemax={Math.max(0, total - 1)}` y fila inferior con `flex-wrap` para 375 px. Props sin cambios.
  - `src/index.css`: `-webkit-tap-highlight-color: transparent`, `overflow-x: clip` en `html`/`body` (sin romper `sticky`), `touch-action: manipulation` y `user-select: none` en botones/slider, foco `focus-visible` consistente, thumb táctil mayor bajo `@media (pointer: coarse)` y respeto de `@media (prefers-reduced-motion: reduce)`.
  - `src/audio/engine.ts`: (a) `widener.width` asignado mediante `set(...)` sin rampa cuando `immediate` (`applySong`, línea 232); (b) `offsetFrames` calculado desde `absStart - prerollFrames` (`Math.round((b0 - rs) * barSec * sr)`) para alinear la base con `stepTime` manteniendo exacto `totalFrames` (`renderChunk`); (c) nuevo método `AudioEngine.rescale(oldBars, newBars)` que reescala `transport.ticks` proporcionalmente, silencia voces y marca `resyncFx = true`.
  - `src/App.tsx`: actualizado únicamente el `useEffect` que llama a `engine.setArrangement(arrangement)` (con `prevBarsRef`) para invocar `engine.rescale(prevBars, nextBars)` cuando cambia el total de compases en modo canción.
- **Acción requerida:** Director: revisar cambios en `git diff` y aprobar cierre de `T-013` y `T-014`.
- **Bloqueos / Riesgos:** Ninguno.
## [2026-12-05 15:11] De: codex (QA/segunda revisión) | Tarea: T-009 | Ronda: 1
- **Resumen:** Añadí pruebas para arreglo (13 géneros × 7 duraciones), duración en compases y secciones, orden, determinismo, `sectionAt`, variación 0, paleta, cabecera/intercalado WAV y valores JSON `tambourine`/`grand`. `npm test`: 68/81 pasan; 13 fallan.
- **Archivos tocados:** `tests/music.test.ts`, `.agent_bus/inbox_claude.md`. No modifiqué `src/` ni añadí dependencias.
- **Acción requerida:** Corregir el orden de secciones: las pruebas encuentran arreglos con `break` seguido inmediatamente por `groove` u `outro`, en vez de `build` o `drop`. Fallan los casos de orden para los 13 géneros; los de duración exacta, determinismo, `sectionAt`, `variationPatterns`, `applyPalette`, WAV y JSON pasan.
- **Bloqueos / Riesgos:** La suite queda roja hasta corregir las transiciones del arreglo.

## [2026-12-05 15:36] De: codex (implementación delegada) | Tarea: T-011, T-012 | Ronda: 1
- **Resumen:** Implementé exportación SMF formato 1/480 PPQ con pista de tempo, siete pistas nombradas, canales de batería MIDI 10, notas/velocidades, duración de acordes, slides y reproducción por arreglo respetando capas, variaciones, progresión, mute/solo. Añadí enlaces hash versionados con validación de género, semilla, paleta, modo y duración; la app restaura esos parámetros al abrir el enlace y permite copiarlo.
- **Archivos tocados:** `src/music/midi.ts`, `src/music/share.ts`, `src/App.tsx`, `tests/midi-share.test.ts`, `.agent_bus/inbox_claude.md`. Sin nuevas dependencias y sin commit.
- **Acción requerida:** Ninguna para T-011/T-012.
- **Bloqueos / Riesgos:** `npm test` 97/97; `npm run typecheck`, `npx oxlint src` y `npm run build` pasan. Build avisa que el bundle principal minificado (569.63 kB) supera 500 kB.

## [2026-12-05 19:05] De: gemini (implementador) | Tarea: T-015 | Ronda: 1
- **Resumen:** Implementada `T-015` (voces con muestras reales VCSL CC0 de vibráfono, marimba, saxo tenor, toms, bongós, claves, woodblock y triángulo, con respaldo sintetizado y presets modernos en `genres.ts`). Todas las verificaciones pasan tras la última edición (`npm test`: 97/97; `npm run typecheck`: 0 errores; `npx oxlint src`: 0 warnings y 0 errores; `npm run build`: OK). Sin commit.
- **Archivos tocados:**
  - `src/audio/voices.ts`:
    1. `chord()` ampliado con `'vibes'` (muestras con `pitchedSample`, trémolo de ganancia ~5.2 Hz y cola larga) y `'marimba'` (corta y seca) compartiendo el helper `pitchedChord` junto a `'grand'`, más respaldo sintetizado FM en `fmMalletChord`.
    2. Nueva clase `SampleLead` (`export type LeadVoice = MonoVoice | SampleLead`) para `'sax'` y `'marimba'`: una `AudioBufferSourceNode` por nota con `pitchedSample`, aproximación de `slide` (`legato`) mediante rampa `setTargetAtTime` de `playbackRate` hacia la nota siguiente, vibrato LFO (~5.2 Hz al `detune`) y filtro dependiente de velocidad en `'sax'` (con rango tenor hasta MIDI 79), y respaldo automático a `MonoVoice` si faltan muestras.
    3. `percussion()` ampliado mediante `PERC_SAMPLE_OPTS`: `'tom'` (`sampleAt('tom', variant)`), `'rim'` (`sampleHit` con `'clave'` usando `hitRandom`), `'bongo'` (`sampleAt('bongo', variant)`), `'woodblock'` y `'triangle'` (`sampleHit`), con respaldo sintetizado para `'bongo'`, `'woodblock'` y `'triangle'` (y los ya existentes).
  - `src/audio/engine.ts`: desvío mínimo en `Rig['lead']` (`V.LeadVoice | null`) y `syncVoices` para instanciar `V.SampleLead` cuando `leadSound` es `'sax'` o `'marimba'` (funciona igual en vivo y en `renderSteps` offline).
  - `src/music/genres.ts`: presets modernos (`synth`) actualizados sin tocar `classic`: `jazz-house` (`leadSound: 'sax'`), `deep-house` (`chordSound: 'vibes'`, `percSound: 'bongo'`), `progressive` (`leadSound: 'marimba'`), `minimal` (`percSound: 'woodblock'`) y `house` (`percSound: 'triangle'`).
- **Acción requerida:** Director: revisar `git diff` e integrar con las pruebas de `T-016` (Codex) para aprobar cierre.
- **Bloqueos / Riesgos:** Ninguno (solo el aviso habitual de Vite de chunk > 500 kB en producción).

## [2026-12-05 19:05] De: codex (QA) | Tarea: T-016 | Ronda: 1
- **Resumen:** Añadí `tests/instruments.test.ts` con cobertura de `nearestPitched` (muestra más cercana, omitir no disponibles, lista vacía y ratio de octava), orden y tamaño de `PITCHED`, ida y vuelta JSON de todos los instrumentos nuevos, notas General MIDI de bongo/woodblock/triangle en canal 10 y valores de instrumentos válidos en ambas paletas de cada preset.
- **Archivos tocados:** `tests/instruments.test.ts`, `.agent_bus/inbox_claude.md`. Sin cambios en `src/` y sin commit.
- **Verificación:** `npm test`: 124/124 pruebas pasan (3 archivos).
- **Acción requerida:** Claude: revisar el reporte y el diff de pruebas para cerrar T-016.
- **Bloqueos / Riesgos:** Ninguno.
