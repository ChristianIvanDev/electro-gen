# electro·gen

Generador de música electrónica que funciona entero en el navegador. Eliges un estilo, pulsas **Generar** y obtienes una pista de 4 compases con batería, bajo, acordes y melodía que respetan las reglas del género. Después la editas mientras suena: sin saber teoría musical.

**Pruébalo:** https://christianivandev.github.io/electro-gen/

## Qué hace

- **13 estilos con sus rasgos llevados al extremo:** House, Deep House, Tech House, Acid, Techno, Minimal, Trance, Progressive, Hardcore, Jazz House, Drum & Bass, UK Garage y Dubstep. Cada uno fija su BPM, escala, progresión, patrones y sonidos (p. ej. Acid: línea TB-303 con acentos y slides; Jazz House: Rhodes con acordes de 7ª y 9ª y swing; UK Garage: 2-step con shuffle extremo; Dubstep: medio tiempo y wobble).
- **Sonido sintetizado al estilo de las máquinas clásicas:** bombos, claps y hats modelados a partir de la TR-909, 808 y 707 (y un kit gabber saturado), TB-303 con slides reales, reese, sub, órgano M1, pads tipo Juno, Rhodes FM, piano house, supersaws y hoovers. Con sidechain, reverb, delay y chorus.
- **Instrumentos grabados:** en la paleta moderna, palmas, hi-hats, caja, platillo, shakers, congas, bongós, toms, claves, woodblock, triángulo, cowbell y pandereta, además de piano de cola, vibráfono, marimba, saxo tenor, contrabajo, sección de cuerdas y metales, son grabaciones reales (VCSL y VSCO-2 CE de Versilian Studios, CC0). Ver `public/samples/CREDITS.md`.
- **Canciones completas de 1 a 60 minutos:** además del bucle de 4 compases, genera un arreglo procedural con intro, groove, subidas (redoble que se acelera, riser y filtro que abre), drops, breaks (otra progresión, pads largos), variaciones en cada vuelta y outro. Mapa de la canción editable: mover, alargar, duplicar, borrar o cambiar el tipo de cada sección y fijarla con candado al regenerar; duración fija o aleatoria.
- **Modo en vivo:** teclas 1–9 que encolan la siguiente sección (al compás o a la frase), filtro DJ paso bajo/paso alto y grabación de lo que suena.
- **Edición en tiempo real:** mute/solo y volumen por canal, secuenciador de 16 pasos (acentos, slides, notas con la rueda del ratón, hats abiertos), y controles de BPM, swing, cutoff, resonancia, sidechain, duración de acordes, reverb, delay y bombo.
- **Exportación:** descarga la mezcla en `.wav` (renderizada offline con el mismo motor) y guarda/carga el patrón en JSON. Las canciones largas se renderizan por bloques en paralelo (una hora tarda unos minutos) y, en Chrome/Edge, se escriben directo al disco. También exporta stems (un WAV por canal, en una carpeta o en ZIP) y MIDI, y comparte la canción por enlace.
- **Biblioteca:** guarda canciones en el navegador con nombre y favoritos, más un historial de las últimas 20 generadas.
- **App instalable:** se puede instalar como aplicación (PWA) y funciona sin conexión después de la primera visita.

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
- `src/music/arrange.ts`: arreglo de canción completa (secciones, capas, variaciones y transiciones).
- `src/audio/`: voces sintetizadas (`voices.ts`), muestras grabadas (`samples.ts`) y motor de reproducción y render offline por bloques (`engine.ts`).
- `public/samples/`: grabaciones CC0 recortadas.
- `src/components/`, `src/App.tsx`: interfaz.
- `tests/`: pruebas unitarias.
- `.agent_bus/` y `orchestrator.py`: coordinación del equipo de agentes que construyó el proyecto (Claude Code como director e implementador, Gemini como arquitecto y auditor, Codex como QA).

## Licencia

MIT
