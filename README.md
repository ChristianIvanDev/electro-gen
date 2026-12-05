# electro·gen

Generador de música electrónica que funciona entero en el navegador. Eliges un estilo, pulsas **Generar** y obtienes una pista de 4 compases con batería, bajo, acordes y melodía que respetan las reglas del género. Después la editas mientras suena: sin saber teoría musical.

**Pruébalo:** https://christianivandev.github.io/electro-gen/

## Qué hace

- **13 estilos con sus rasgos llevados al extremo:** House, Deep House, Tech House, Acid, Techno, Minimal, Trance, Progressive, Hardcore, Jazz House, Drum & Bass, UK Garage y Dubstep. Cada uno fija su BPM, escala, progresión, patrones y sonidos (p. ej. Acid: línea TB-303 con acentos y slides; Jazz House: Rhodes con acordes de 7ª y 9ª y swing; UK Garage: 2-step con shuffle extremo; Dubstep: medio tiempo y wobble).
- **Sonido sintetizado al estilo de las máquinas clásicas:** bombos, claps y hats modelados a partir de la TR-909, 808 y 707 (y un kit gabber saturado), TB-303 con slides reales, reese, sub, órgano M1, pads tipo Juno, Rhodes FM, piano house, supersaws y hoovers. Con sidechain, reverb, delay y chorus.
- **Edición en tiempo real:** mute/solo y volumen por canal, secuenciador de 16 pasos (acentos, slides, notas con la rueda del ratón, hats abiertos), y controles de BPM, swing, cutoff, resonancia, sidechain, duración de acordes, reverb, delay y bombo.
- **Exportación:** descarga la mezcla en `.wav` (renderizada offline con el mismo motor) y guarda/carga el patrón en JSON.

Todo el audio se genera con Web Audio API y [Tone.js](https://tonejs.github.io/): no hay samples, servidor ni costes.

## Desarrollo

```bash
npm install
npm run dev      # servidor local
npm test         # pruebas (Vitest)
npm run build    # compilación para producción
```

Stack: React, TypeScript, Tailwind CSS, Tone.js y Vite. Se despliega solo en GitHub Pages con cada push a `main`.

### Estructura

- `src/music/`: reglas musicales sin dependencias de audio (géneros, escalas y acordes, generador con semilla, JSON y WAV). Se prueba en Node.
- `src/audio/`: voces sintetizadas (`voices.ts`) y motor de reproducción y render offline (`engine.ts`).
- `src/components/`, `src/App.tsx`: interfaz.
- `tests/`: pruebas unitarias.
- `.agent_bus/` y `orchestrator.py`: coordinación del equipo de agentes que construyó el proyecto (Claude Code como director e implementador, Gemini como arquitecto y auditor, Codex como QA).

## Licencia

MIT
