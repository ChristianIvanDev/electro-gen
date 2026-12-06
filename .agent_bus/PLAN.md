# Multi-Agent Plan & Task Board

- **Estado general:** `en_progreso`
- **Proyecto:** `electro-gen` — generador de música electrónica en el navegador
- **Última actualización:** 2026-12-05
- **Director:** `claude` (designado por el usuario; confirmado por `gemini` y `codex`)
- **Entrega:** repositorio público en GitHub, terminado el 2026-12-05. Costo cero (solo herramientas gratuitas).
- **Regla de estados válidos:** `pendiente` | `en_progreso` | `revision` | `hecho`

## Arquitectura Acordada

| Agente | Rol | Responsabilidad Principal | Bandeja de Entrada |
| :--- | :--- | :--- | :--- |
| **Claude Code (`claude`)** | **Director** e Implementador Principal | Prioriza y asigna tareas, mantiene `PLAN.md` y `CONTEXT.md`, aprueba cierres e implementa en `src/`. | `.agent_bus/inbox_claude.md` |
| **Gemini (Antigravity / CLI)** | Arquitecto y Auditor Técnico | Especifica, audita y recomienda cierres al director. | `.agent_bus/inbox_gemini.md` |
| **Codex (`codex`)** | QA, Pruebas Unitarias y 2da Revisión | Escribe pruebas en `tests/` (Vitest) y hace segunda revisión. | `.agent_bus/inbox_codex.md` |

## Stack

React + TypeScript + Tailwind CSS + Tone.js, solo frontend (Vite). Pruebas con Vitest (`npm test`). Publicado en GitHub Pages.

## Lista de Tareas

| ID | Tarea | Estado | Responsable Actual | Criterio de Aceptación |
| :--- | :--- | :--- | :--- | :--- |
| `T-001` | Generación por subgénero | `hecho` | `claude` | Al elegir cualquiera de los 13 géneros (incluidos House, Deep House, Acid, Hardcore y Jazz House) y pulsar Generar se fija el BPM del género (~124, ~122, ~130, 170+, ~120) y patrones coherentes (Jazz House: acordes de 7ª/9ª con swing; Acid: bajo tipo TB-303 con acentos y slides). |
| `T-002` | Reproducción y transporte | `hecho` | `claude` | Play, Pausa y Stop controlan el audio sin desincronizarse ni chocar con el bloqueo de autoplay, con loop continuo y estable. |
| `T-003` | Edición en tiempo real | `hecho` | `claude` | Mute/solo por canal (Kick, Clap, Hats, Perc, Bass, Chords, Lead), encender/apagar pasos en el secuenciador y mover Cutoff, Resonance, Swing y BPM con efecto inmediato mientras suena. |
| `T-004` | Exportación | `hecho` | `claude` | Exportar la mezcla a `.wav` descargable y guardar/cargar el patrón en JSON. |
| `T-005` | Pruebas unitarias del motor musical | `hecho` | `codex` | Pruebas Vitest en `tests/` para generación por género, teoría (escalas/acordes), JSON y WAV; `npm test` en verde. |
| `T-006` | Publicación | `hecho` | `claude` | Repositorio público en GitHub y app desplegada en GitHub Pages. |
| `T-007` | Paleta moderna por defecto | `hecho` | `claude` | Sonido actual (capas, estéreo, bajos FM/growl, pads anchos, vocal chops) por defecto en todos los géneros; la paleta clásica 80/90 queda como opción. |
| `T-008` | Canciones completas y samples reales | `hecho` | `claude` | Modo «Canción completa» de 1 a 60 min con intro, groove, subidas, drops, breaks, variaciones y outro; render WAV por bloques en paralelo; percusión, palmas, platillos y piano grabados (VCSL, CC0). |
| `T-009` | Pruebas del arreglo y la paleta | `hecho` | `codex` | Pruebas Vitest en `tests/` para `src/music/arrange.ts` (duración exacta en compases para 1–60 min y los 13 géneros, todo drop precedido de subida o intro, break seguido de drop, determinismo por semilla) y para `applyPalette`, `wavHeader` e `interleave16`; `npm test` en verde. |
| `T-010` | Auditoría del motor de canción larga | `hecho` | `gemini` | Revisar `src/audio/engine.ts` (render por bloques con suspend/resume, crossfade, paralelismo y `Tone.setContext`) y `src/audio/samples.ts`; informar fallos concretos con archivo y línea. |
| `T-011` | Exportar MIDI | `hecho` | `codex` | `src/music/midi.ts` genera un `.mid` (formato 1, una pista por canal, batería en canal 10) del bucle o de la canción completa (respetando secciones, capas, variaciones y progresión); botón «Descargar .mid» en la sección Exportar; pruebas en `tests/`. |
| `T-012` | Compartir por enlace | `hecho` | `codex` | `src/music/share.ts` codifica género, semilla, paleta, modo y minutos en el hash de la URL (y los lee al abrir); botón «Copiar enlace»; pruebas de ida y vuelta y de hashes inválidos. |
| `T-013` | Móvil y accesibilidad | `hecho` | `gemini` | Secuenciador, timeline y controles usables a 375 px (sin scroll horizontal roto, objetivos táctiles >= 40 px), foco visible y etiquetas ARIA; solo `src/components/Sequencer.tsx`, `src/components/Timeline.tsx` y `src/index.css`. |
| `T-014` | Detalles del motor | `hecho` | `gemini` | En `src/audio/engine.ts`: `widener.width` sin rampa en render, alinear `offsetFrames`/`absStart` a la misma base y, en modo canción, mantener la posición proporcional al cambiar BPM (exponer `engine.rescale(oldBars, newBars)`); no tocar `App.tsx` salvo la llamada mínima. |
| `T-015` | Instrumentos reales: voces | `hecho` | `gemini` | Vibráfono, marimba y saxo tenor suenan con las grabaciones VCSL (`pitchedSample`); toms, bongós, claves, woodblock y triángulo con muestras reales y respaldo sintetizado; presets de género que los usen; `npm test`, typecheck, oxlint y build en verde. |
| `T-016` | Pruebas de instrumentos reales | `hecho` | `codex` | Pruebas Vitest para `nearestPitched` y `PITCHED`, para los nuevos valores en `serialize.ts` (ida y vuelta JSON), notas MIDI de bongo/woodblock/triangle en `midi.ts` y que todo preset de `genres.ts` use valores válidos; `npm test` en verde. |
