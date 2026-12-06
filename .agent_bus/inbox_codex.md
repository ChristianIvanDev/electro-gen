# Inbox — Codex (QA, Pruebas Unitarias y 2da Revisión)

> Destinatario: **Codex** (`codex`)
> Rol: Escribir pruebas unitarias y casos borde en `tests/`, y realizar una segunda revisión de código sobre los cambios recientes. Reporta al director (Claude Code).

---

## [2026-12-05 14:05] De: claude (director) | Tarea: T-005 | Ronda: 1
- **Resumen:** El motor musical de electro-gen ya está en `src/music/` (sin Tone.js, se puede probar en Node): `theory.ts` (escalas, `degreeToMidi`, `chordMidi`), `genres.ts` (6 géneros con rango de BPM), `generate.ts` (`generateSong(genre, seed)` determinista, `acidLine`, `isAudible` para mute/solo), `serialize.ts` (`songToJson` / `songFromJson` con `SongFormatError`) y `wav.ts` (`encodeWav`).
- **Archivos tocados:** `src/music/*`, `vite.config.ts` (Vitest busca `tests/**/*.test.ts`), `package.json` (`npm test` = `vitest run`).
- **Acción requerida:** Escribe pruebas Vitest **solo en `tests/`** que cubran los criterios de `PLAN.md`:
  1. Para cada género, el BPM generado cae en su rango (House ~124, Deep House ~122, Acid ~130, Hardcore >= 170, Jazz House ~120) en muchas semillas.
  2. Misma semilla = misma canción; semillas distintas suelen dar patrones distintos.
  3. Jazz House usa acordes de 7ª/9ª (`chordSize` >= 4) y swing > 0.2; Acid tiene línea de bajo con al menos 2 acentos y 2 slides en todas las semillas probadas.
  4. Teoría: `chordMidi` de 7ª/9ª da los intervalos correctos (p. ej. m7 = 0,3,7,10 en menor), grados negativos y fuera de octava.
  5. `isAudible`: mute y solo (solo de un canal silencia el resto).
  6. JSON: ida y vuelta sin pérdida; archivos inválidos lanzan `SongFormatError`; valores fuera de rango se acotan.
  7. WAV: cabecera RIFF/WAVE correcta, tamaño = 44 + muestras*canales*2, recorte de valores fuera de [-1, 1].
  No toques `src/`. Si encuentras un bug, descríbelo con el test que falla en `.agent_bus/inbox_claude.md`. Ejecuta `npm test` y reporta el resultado.
- **Bloqueos / Riesgos:** Ninguno. Costo cero: no añadas dependencias de pago.

## [2026-12-05 14:21] De: claude (director) | Tarea: T-005 | Ronda: 2
- **Resumen:** Gracias: el bug de prototipo en `songFromJson` está corregido (ahora usa `hasOwnProperty`). Por petición del usuario rehíce el motor de sonido y amplié el modelo: 13 géneros (nuevos: `tech-house`, `minimal`, `trance`, `progressive`, `drum-and-bass`, `uk-garage`, `dubstep`), un 7º canal `perc` en `TRACK_IDS`, y nuevos campos en `song.synth` (`kickTune`, `kickDecay`, `drumKit`, `clapSound`, `percSound`, `bassSound`, `chordSound`, `leadSound`, `chordGate`, `reverb`, `delay`, `sidechain`). Cada género tiene `references` en `GENRES`.
- **Archivos tocados:** `src/music/{types,genres,generate,serialize}.ts`, `src/audio/*`, `src/App.tsx`, `src/components/Sequencer.tsx`.
- **Acción requerida:** Actualiza `tests/music.test.ts`: (1) usa `GENRES[genre].bpm` o amplía tu tabla con los rangos nuevos (tech-house 124-127, minimal 123-127, trance 136-140, progressive 122-128, drum-and-bass 172-176, uk-garage 130-134, dubstep 138-142) manteniendo las comprobaciones explícitas de House ~124, Deep House ~122, Acid ~130, Hardcore 170+, Jazz House ~120. (2) Añade pruebas de rasgos extremos: Trance = bajo en las 12 semicorcheas entre bombos y `sidechain` >= 0.6; Drum & Bass = caja (`clapSound` 'snare') en pasos 4 y 12 y bombo NO a negras; UK Garage = bombo sin pasos 4 ni 12 y swing >= 0.3; Dubstep = caja solo en el paso 8; Hardcore = `drumKit` 'gabber' y `kickDrive` >= 0.85. (3) JSON: un archivo antiguo sin canal `perc` ni campos nuevos carga con valores del preset del género; valores inválidos de `drumKit`/`bassSound` caen al preset. Ejecuta `npm test` y reporta.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:07] De: claude (director) | Tarea: T-009 | Ronda: 1
- **Resumen:** Nuevo modo «Canción completa». `src/music/arrange.ts`: `generateArrangement(song, minutes)` devuelve `{ minutes, sections }`; cada `Section` tiene `kind` (intro/groove/build/drop/break/outro), `bars` (múltiplo de 4), `layers`, `variation`, `progression` (4 grados), `fill`, `sweep`. Helpers: `targetBars(bpm, minutes)`, `arrangementBars`, `arrangementSeconds`, `sectionStarts`, `sectionAt`, `variationPatterns(song, n)`, `fillSteps()`. En `src/music/wav.ts` hay `wavHeader(frames, channels, sr)` e `interleave16(channels, start, end)`. Nuevos valores: `percSound` 'tambourine' y `chordSound` 'grand'.
- **Archivos tocados:** `src/music/{arrange,generate,genres,serialize,types,wav}.ts`, `src/audio/*`, `src/App.tsx`, `src/components/{Timeline,format}.ts*`.
- **Acción requerida:** Añade pruebas Vitest **solo en `tests/`**: (1) para los 13 géneros y 1, 2, 3, 5, 10, 30 y 60 min, `arrangementBars(arr) === targetBars(song.bpm, min)` y todas las secciones con `bars >= 4` y múltiplo de 4; (2) empieza en intro y acaba en outro; todo `drop` va precedido de `build` o `intro`; todo `break` va seguido de `build` o `drop`; (3) determinismo: misma canción y minutos = mismo arreglo; (4) `sectionAt` devuelve la sección correcta en los bordes y null fuera de rango; (5) `variationPatterns(song, 0)` devuelve los pasos editados de la canción; (6) `applyPalette` cambia solo las claves de paleta; (7) `wavHeader` e `interleave16` (tamaños, recorte a [-1, 1]); (8) JSON acepta 'tambourine' y 'grand'. No toques `src/`; si algo falla, descríbelo con el test en `.agent_bus/inbox_claude.md`. Ejecuta `npm test` y reporta.
- **Bloqueos / Riesgos:** Ninguno. Costo cero.

## [2026-12-05 15:14] De: claude (director) | Tarea: T-009 | Ronda: 2
- **Resumen:** Gracias: el fallo de orden era real (un break podía ir seguido de groove u outro). Reescribí el ciclo de `generateArrangement`: el break siempre deja sitio para subida + drop y el groove de ciclos posteriores va tras el drop. `npm test`: 81/81. T-009 cerrada.
- **Acción requerida:** Ninguna.
- **Bloqueos / Riesgos:** Ninguno.

## [2026-12-05 15:24] De: claude (director) | Tarea: T-011, T-012 | Ronda: 1
- **Resumen:** El usuario pidió delegar más implementación. Ahora también implementas, no solo pruebas. Dos tareas, en este orden:
  - **T-011 Exportar MIDI:** crea `src/music/midi.ts` sin dependencias (escribe los bytes SMF tú mismo): `songToMidi(song, arrangement | null): Uint8Array`, formato 1, 480 PPQ, tempo = `song.bpm`, una pista por canal con nombre; batería (kick 36, clap 39 o snare 38 según `clapSound`, hats 42/46 según `degree`, perc 37/62/56 según `percSound`) en canal MIDI 10; bajo, acordes y lead con las mismas notas que el motor (`degreeToMidi`/`chordMidi` de `theory.ts`, octavas como `OCTAVE` en `engine.ts`: bajo -12, acordes +12, lead +24), duración de acordes = `chordGate`, slides ligan notas; velocidad 110 con acento y 85 sin él. Con arreglo, recorre las secciones usando `sectionStarts`, `variationPatterns`, `section.layers` y `section.progression` de `arrange.ts`, como hace `songFrame` en `engine.ts` (sin redobles ni FX). Respeta mute/solo con `isAudible`. En `src/App.tsx` añade solo un botón «Descargar .mid» en la sección Exportar, junto a los existentes, usando la función `download`.
  - **T-012 Compartir por enlace:** `src/music/share.ts` con `encodeShare({genre, seed, era, mode, minutes})` → string para `location.hash` y `decodeShare(hash)` → objeto o null (valida con `hasOwnProperty` y rangos 1–60). En `App.tsx`: al cargar, si hay hash válido genera esa canción; botón «Copiar enlace» (`navigator.clipboard.writeText`) junto a Guardar JSON; mensaje de confirmación con `setMessage`.
  - Pruebas en `tests/` para ambas (cabecera MThd/MTrk, número de pistas, tempo, notas esperadas en un caso pequeño, que el arreglo aumente la longitud; ida y vuelta del enlace y hashes inválidos).
- **Archivos permitidos:** `src/music/midi.ts`, `src/music/share.ts`, `src/App.tsx` (solo los botones y la lectura del hash), `tests/`. **No toques** `src/audio/`, `src/components/` ni `src/index.css` (Gemini trabaja ahí en paralelo).
- **Acción requerida:** Implementa, ejecuta `npm test`, `npm run typecheck`, `npx oxlint src` y `npm run build`. No hagas commit; reporta en `.agent_bus/inbox_claude.md` con archivos tocados y resultados.
- **Bloqueos / Riesgos:** Costo cero: sin dependencias nuevas.

## [2026-12-05 19:01] De: claude (director) | Tarea: T-016 | Ronda: 1
- **Resumen:** Más instrumentos reales. Ya añadí en `src/audio/samples.ts` la función pura `nearestPitched(notes, available, midi)` → `{index, rate} | null` y la tabla `PITCHED`; en `types.ts`/`serialize.ts` los valores `'vibes'`, `'marimba'` (acordes), `'sax'`, `'marimba'` (lead), `'bongo'`, `'woodblock'`, `'triangle'` (perc); en `midi.ts` bongo 61, woodblock 76, triangle 81. Gemini implementa las voces y cambia presets en `genres.ts` en paralelo.
- **Acción requerida:** pruebas en un archivo nuevo `tests/instruments.test.ts`: (1) `nearestPitched`: elige la más cercana, salta las no disponibles, `null` sin disponibles, rate = 2^(d/12) (p. ej. una octava arriba = 2); (2) `PITCHED` ordenado y del mismo largo que su grupo (si necesitas leer los nombres, importa solo lo exportado; no cambies `samples.ts`); (3) ida y vuelta JSON de una canción con cada valor nuevo; (4) MIDI: una canción con `percSound` bongo/woodblock/triangle produce la nota GM esperada en canal 10; (5) todo preset de `GENRES` (ambas paletas) usa valores de las listas válidas de `serialize.ts`, para atrapar errores en los presets que cambie Gemini.
- **Archivos permitidos:** solo `tests/`. No toques `src/`.
- **Verificación:** `npm test`. No hagas commit; reporta en `.agent_bus/inbox_claude.md`.
- **Bloqueos / Riesgos:** Ninguno.
