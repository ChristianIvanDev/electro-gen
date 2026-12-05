# Contexto Compartido y Reglas de División de Archivos

Este archivo define los límites estrictos de escritura para evitar conflictos de edición simultánea entre agentes.

## 1. Propiedad de Rutas (Ownership)

| Agente | Puede Modificar (Lectura/Escritura) | Solo Lectura |
| :--- | :--- | :--- |
| **Claude Code (Director e Implementador)** | `.agent_bus/PLAN.md`, `.agent_bus/CONTEXT.md`, `src/`, `app/`, `lib/`, `orchestrator.py`, `.agent_bus/inbox_gemini.md`, `.agent_bus/inbox_codex.md` | `tests/`, `docs/` |
| **Gemini (Arquitecto y Auditor)** | `docs/`, `.agent_bus/inbox_claude.md`, `.agent_bus/inbox_codex.md` | Todo el resto del repositorio, incluidos `.agent_bus/PLAN.md` y `.agent_bus/CONTEXT.md` |
| **Codex (Tests & Auditoría)** | `tests/`, `__tests__/`, `*.test.*`, `test_*.py`, `.agent_bus/inbox_gemini.md`, `.agent_bus/inbox_claude.md` | `src/`, `app/`, `lib/`, `.agent_bus/PLAN.md`, `.agent_bus/CONTEXT.md` |

> `PLAN.md` y `CONTEXT.md` tienen un solo escritor: el director. Gemini y Codex proponen cambios (tareas nuevas, criterios, reglas) mediante `inbox_claude.md`.
>
> **Excepción para `orchestrator.py`:** el script actualiza el estado y el responsable de las tareas en `PLAN.md` de forma automática.

## 2. Reglas de Seguridad y Concurrencia

1. **Un solo escritor por turno:** Los agentes se ejecutan de forma secuencial por ronda (`Director asigna -> Gemini especifica -> Claude implementa -> Codex prueba -> Verificación -> Gemini audita -> Director cierra`). Nunca ejecutes dos agentes con permisos de escritura en paralelo sobre la misma carpeta.
2. **Prohibido editar fuera de tu dominio:**
   - Claude Code **no** debe modificar archivos dentro de `tests/` salvo indicación explícita del usuario o petición de Codex en `inbox_claude.md`.
   - Codex **no** debe modificar código de producción (`src/`, `app/`, `lib/`); si detecta un bug, debe reportarlo con test reproducible en `inbox_claude.md` e `inbox_gemini.md`.
3. **Verificación objetiva obligatoria:** Ninguna tarea puede pasar a `hecho` sin que `orchestrator.py` ejecute exitosamente la suite de verificación (tests / linter) y sin la auditoría de Gemini. El paso final `revision` → `hecho` lo hace el director.
4. **Límite de rondas:** `MAX_ROUNDS = 3`. Si tras 3 rondas la verificación objetiva sigue fallando, la tarea pasa a `revision` y el director decide con el usuario cómo desbloquearla.

## 3. Formato de Mensajes en Bandejas (`inbox_*.md`)

Cada agente debe sobrescribir o añadir al final de la bandeja destino con el siguiente encabezado:

```markdown
## [YYYY-MM-DD HH:MM] De: <agente_origen> | Tarea: <T-XXX> | Ronda: <N>
- **Resumen:** ...
- **Archivos tocados:** ...
- **Acción requerida:** ...
- **Bloqueos / Riesgos:** Ninguno | ...
```
