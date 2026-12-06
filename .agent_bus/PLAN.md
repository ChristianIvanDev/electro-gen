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
| `T-017` | Exportar stems | `hecho` | `codex` | Botón «Exportar stems» que genera un WAV por canal audible (bucle o canción completa, mismas secciones y capas que el WAV normal); en Chromium se guardan en una carpeta (`showDirectoryPicker`), si no, ZIP en memoria sin dependencias; progreso y cancelar; pruebas del ZIP. |
| `T-018` | Biblioteca de canciones | `hecho` | `codex` | Guardar en `localStorage` canciones con nombre, género, duración, fecha y favorito; abrir, renombrar, borrar; historial de las últimas 20 generadas; pruebas de `src/music/library.ts`. |
| `T-019` | Mapa de canción editable | `hecho` | `gemini` | En el timeline: seleccionar sección, moverla, cambiar su largo (múltiplos de 4), duplicar, borrar, cambiar tipo y fijarla al regenerar; el arreglo editado suena, se exporta (WAV, MIDI, stems) y se puede restaurar; pruebas de los helpers. |
| `T-020` | Modo en vivo | `hecho` | `gemini` | Panel en vivo: teclas que encolan la siguiente sección (al final del compás o frase), perilla de filtro de actuación y grabar lo que suena a un archivo descargable. |
| `T-021` | PWA sin conexión | `hecho` | `claude` | Manifest, iconos y service worker propios (sin dependencias); instalable y usable sin red tras la primera visita. |
| `T-022` | Contrabajo, cuerdas y metales | `hecho` | `gemini` | Bajo `'upright'` (contrabajo pizzicato real), acordes `'strings'` (sección de cuerdas, ataque lento, cola larga) y `'brass'` (stab de trompetas + trombones) con muestras VSCO-2 CE y respaldo sintetizado; presets que los usen; verificaciones en verde. |
| `T-023` | Carga diferida | `hecho` | `claude` | Tone.js y motor se cargan al primer Play/exportación; bundle inicial bien por debajo de 500 kB. |
| `T-024` | Stems que suman la mezcla | `pendiente` | `codex` | Opción de stems «sin master»: la suma de todos los stems coincide con la mezcla sin master (error < -60 dB); el sidechain bombea igual aunque el bombo no suene en ese stem. |
| `T-025` | Interfaz por pestañas y guía | `pendiente` | `codex` | Pestañas Crear / Arreglo / En vivo / Exportar / Biblioteca (accesibles, por teclado, recuerdan la última), transporte siempre visible y guía corta de 3–4 pasos la primera vez (descartable). |
| `T-026` | Deshacer / rehacer | `pendiente` | `codex` | Ctrl+Z / Ctrl+Shift+Z (y Ctrl+Y) y botones para ediciones de secuenciador, controles, mapa de canción y Generar; historial de 100 pasos; pruebas del hook puro. |
| `T-027` | Visualizador | `pendiente` | `codex` | Espectro/onda en vivo desde un `AnalyserNode` del maestro, a 60 fps sin bloquear, respeta `prefers-reduced-motion`, botón de pantalla completa para actuar. |
| `T-028` | Enlace con mapa editado | `hecho` | `codex` | El enlace compartido incluye el mapa editado comprimido (`CompressionStream` deflate-raw + base64url) cuando existe; enlaces viejos siguen funcionando; pruebas de ida y vuelta. |
| `T-029` | Aviso de nueva versión | `hecho` | `codex` | Cuando hay una versión nueva publicada, un aviso «Nueva versión disponible · Actualizar» recarga con el service worker nuevo. |
| `T-030` | Controlador MIDI | `hecho` | `codex` | Web MIDI: pads/notas disparan secciones, un CC controla el filtro DJ, aprender asignación; módulo puro probado. |
| `T-031` | Pruebas E2E | `pendiente` | `codex` | Playwright con el Chrome instalado: generar, editar mapa, deshacer, biblioteca, exportar WAV/MIDI/stems, enlace compartido; `npm run e2e` en verde. |
| `T-032` | Interfaz en inglés | `pendiente` | `codex` | Selector Español/English que recuerda la elección y detecta el idioma del navegador; todos los textos y etiquetas ARIA traducidos. |
| `T-033` | Tomas y capas reales | `hecho` | `claude` | Segunda toma y capa suave para los instrumentos afinados principales (con permiso de descarga). |
| `T-034` | Demo por género y niveles | `hecho` | `claude` | WAV de muestra con los 13 géneros para escuchar y ajuste de niveles atípicos. |
