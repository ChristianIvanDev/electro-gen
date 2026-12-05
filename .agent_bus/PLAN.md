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
| `T-009` | Pruebas del arreglo y la paleta | `pendiente` | `codex` | Pruebas Vitest en `tests/` para `src/music/arrange.ts` (duración exacta en compases para 1–60 min y los 13 géneros, todo drop precedido de subida o intro, break seguido de drop, determinismo por semilla) y para `applyPalette`, `wavHeader` e `interleave16`; `npm test` en verde. |
| `T-010` | Auditoría del motor de canción larga | `pendiente` | `gemini` | Revisar `src/audio/engine.ts` (render por bloques con suspend/resume, crossfade, paralelismo y `Tone.setContext`) y `src/audio/samples.ts`; informar fallos concretos con archivo y línea. |
