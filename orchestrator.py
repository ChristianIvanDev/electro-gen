#!/usr/bin/env python3
"""Local multi-agent orchestrator for Gemini, Claude Code, and Codex.

Reads the active task from `.agent_bus/PLAN.md`, coordinates sequential turns
across local agent CLIs via `subprocess` with strict timeouts and error
handling, enforces a hard `MAX_ROUNDS = 3` limit, and runs objective
verification before closing any round.

Roles: Claude Code is the director (assigns, keeps PLAN.md/CONTEXT.md, closes
tasks) and main implementer; Gemini specifies and audits; Codex writes tests.
Flow per task: pendiente -> en_progreso (rounds) -> revision/gemini (audit)
-> revision/claude (director decides) -> hecho (set by the director).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

MAX_ROUNDS = 3
DEFAULT_TIMEOUT_SEC = 300
VALID_STATUSES = ("pendiente", "en_progreso", "revision", "hecho")

PROJECT_ROOT = Path(__file__).resolve().parent
BUS_DIR = PROJECT_ROOT / ".agent_bus"
PLAN_PATH = BUS_DIR / "PLAN.md"
CONTEXT_PATH = BUS_DIR / "CONTEXT.md"
LOG_PATH = BUS_DIR / "log.jsonl"
INBOX_PATHS = {
    "gemini": BUS_DIR / "inbox_gemini.md",
    "claude": BUS_DIR / "inbox_claude.md",
    "codex": BUS_DIR / "inbox_codex.md",
}

DIRECTOR = "claude"
RUN_ID = datetime.now().strftime("%Y%m%d-%H%M%S")
DRY_RUN = False  # Se activa con --dry-run: no escribe en log.jsonl ni ejecuta la verificación.

# Filas de ejemplo que nunca deben ejecutarse (texto de la plantilla inicial).
PLACEHOLDER_RE = re.compile(r"reemplazar esta fila", re.IGNORECASE)

TASK_ROW_RE = re.compile(
    r"^\|\s*`?(?P<id>T-\d+)`?\s*\|\s*(?P<title>[^|]+?)\s*\|\s*`?(?P<status>pendiente|en_progreso|revision|hecho)`?\s*\|\s*`?(?P<owner>[^|`]+?)`?\s*\|\s*(?P<acceptance>[^|]+?)\s*\|$"
)


@dataclass
class Task:
    """Represents a single task row parsed from `.agent_bus/PLAN.md`."""

    task_id: str
    title: str
    status: str
    owner: str
    acceptance: str
    line_index: int


@dataclass
class TurnResult:
    """Result of invoking an agent CLI or verification command."""

    ok: bool
    exit_code: int
    duration_sec: float
    output: str
    error: str = ""


def local_now_iso() -> str:
    """Return the current local time as an ISO timestamp with UTC offset."""
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def append_log(entry: dict) -> None:
    """Append a structured JSON event line to `.agent_bus/log.jsonl` (no-op in dry-run)."""
    if DRY_RUN:
        return
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    record = {"timestamp": local_now_iso(), "run_id": RUN_ID, **entry}
    with LOG_PATH.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(record, ensure_ascii=False) + "\n")


def resolve_executable(name: str) -> str | None:
    """Resolve a CLI executable across PATH and known Windows install paths."""
    env_override = os.environ.get(f"{name.upper()}_BIN")
    if env_override and Path(env_override).is_file():
        return env_override

    found = shutil.which(name)
    if found:
        return found

    if name == "codex":
        bundled_codex = (
            Path.home()
            / ".codex"
            / "plugins"
            / ".plugin-appserver"
            / "codex.exe"
        )
        if bundled_codex.is_file():
            return str(bundled_codex)

    return None


def check_environment() -> dict[str, str | None]:
    """Inspect required CLIs and `.agent_bus/` files."""
    tools = {
        "claude": resolve_executable("claude"),
        "codex": resolve_executable("codex"),
        "gemini": resolve_executable("gemini"),
        "python": resolve_executable("python"),
        "node": resolve_executable("node"),
    }
    return tools


def parse_tasks(plan_text: str) -> list[Task]:
    """Parse task table rows from `.agent_bus/PLAN.md`."""
    tasks: list[Task] = []
    for idx, raw_line in enumerate(plan_text.splitlines()):
        match = TASK_ROW_RE.match(raw_line.strip())
        if match:
            tasks.append(
                Task(
                    task_id=match.group("id").strip(),
                    title=match.group("title").strip(),
                    status=match.group("status").strip(),
                    owner=match.group("owner").strip(),
                    acceptance=match.group("acceptance").strip(),
                    line_index=idx,
                )
            )
    return tasks


def is_placeholder(task: Task) -> bool:
    """True if the row is still the template example and must not be executed."""
    return bool(PLACEHOLDER_RE.search(task.title) or PLACEHOLDER_RE.search(task.acceptance))


def select_active_task(tasks: list[Task], target_id: str | None = None) -> Task | None:
    """Pick the active task by explicit ID or status priority."""
    if target_id:
        for task in tasks:
            if task.task_id == target_id:
                return task if task.status != "hecho" else None
        return None

    for preferred_status in ("en_progreso", "revision", "pendiente"):
        for task in tasks:
            if task.status == preferred_status:
                return task
    return None


def update_task_in_plan(task_id: str, new_status: str, new_owner: str) -> bool:
    """Update status and owner for `task_id` inside `.agent_bus/PLAN.md`.

    Re-reads the file each time so changes made by an agent during the run are
    respected. Never downgrades a task that is already `hecho`. Returns True if
    the row was written.
    """
    if new_status not in VALID_STATUSES:
        raise ValueError(f"Invalid status: {new_status}")

    lines = PLAN_PATH.read_text(encoding="utf-8").splitlines()
    updated = False
    for idx, line in enumerate(lines):
        match = TASK_ROW_RE.match(line.strip())
        if match and match.group("id").strip() == task_id:
            if match.group("status") == "hecho" and new_status != "hecho":
                append_log(
                    {
                        "task_id": task_id,
                        "agent": "orchestrator",
                        "event": "plan_update_skipped",
                        "status": "already_done",
                        "summary": f"{task_id} ya está en `hecho`; no se cambia a `{new_status}`.",
                    }
                )
                return False
            title = match.group("title").strip()
            acceptance = match.group("acceptance").strip()
            lines[idx] = (
                f"| `{task_id}` | {title} | `{new_status}` | `{new_owner}` | {acceptance} |"
            )
            updated = True
            break

    if not updated:
        raise KeyError(f"Task {task_id} not found in {PLAN_PATH}")

    PLAN_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return True


def read_inbox(agent: str) -> str:
    """Read an agent's inbox file safely."""
    path = INBOX_PATHS[agent]
    if not path.is_file():
        return ""
    return path.read_text(encoding="utf-8")


def append_inbox(agent: str, sender: str, task_id: str, round_num: int, summary: str, action: str) -> None:
    """Append a structured handoff message to a target agent's inbox."""
    stamp = datetime.now().strftime("%Y-%m-%d %H:%M")
    block = (
        f"\n## [{stamp}] De: {sender} | Tarea: {task_id} | Ronda: {round_num}\n"
        f"- **Resumen:** {summary}\n"
        f"- **Acción requerida:** {action}\n"
    )
    path = INBOX_PATHS[agent]
    current = path.read_text(encoding="utf-8") if path.is_file() else ""
    path.write_text(current.rstrip() + "\n" + block, encoding="utf-8")


def run_subprocess(
    cmd: list[str],
    *,
    prompt_stdin: str | None = None,
    timeout_sec: int = DEFAULT_TIMEOUT_SEC,
    cwd: Path = PROJECT_ROOT,
) -> TurnResult:
    """Execute a subprocess safely with timeout and structured error capture.

    On timeout the whole process tree is killed. On Windows the CLIs are `.CMD`
    shims that start `node` as a grandchild; killing only the shim leaves `node`
    holding the pipes open and the orchestrator hangs.
    """
    start = time.monotonic()
    popen_kwargs: dict = {}
    if os.name == "nt":
        popen_kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        popen_kwargs["start_new_session"] = True

    try:
        proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE if prompt_stdin is not None else subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            cwd=str(cwd),
            shell=False,
            **popen_kwargs,
        )
    except FileNotFoundError as exc:
        return TurnResult(
            ok=False,
            exit_code=127,
            duration_sec=round(time.monotonic() - start, 2),
            output="",
            error=f"Ejecutable no encontrado: {exc}",
        )
    except OSError as exc:
        return TurnResult(
            ok=False,
            exit_code=1,
            duration_sec=round(time.monotonic() - start, 2),
            output="",
            error=f"Error del sistema al ejecutar comando: {exc}",
        )

    try:
        out, err = proc.communicate(input=prompt_stdin, timeout=timeout_sec)
    except subprocess.TimeoutExpired:
        kill_process_tree(proc)
        try:
            out, err = proc.communicate(timeout=10)
        except subprocess.TimeoutExpired:
            out, err = "", ""
        return TurnResult(
            ok=False,
            exit_code=124,
            duration_sec=round(time.monotonic() - start, 2),
            output=(out or "").strip(),
            error=f"Timeout tras {timeout_sec}s ejecutando {' '.join(cmd)}",
        )

    return TurnResult(
        ok=(proc.returncode == 0),
        exit_code=proc.returncode,
        duration_sec=round(time.monotonic() - start, 2),
        output=(out or "").strip(),
        error=(err or "").strip(),
    )


def kill_process_tree(proc: subprocess.Popen) -> None:
    """Kill `proc` and every process it started."""
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    else:
        import signal

        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        proc.kill()
    except OSError:
        pass


def build_agent_prompt(agent: str, task: Task, round_num: int, mode: str = "work") -> str:
    """Build a focused, role-scoped prompt referencing `.agent_bus/` files.

    `mode="audit"` is only used for Gemini on tasks in `revision`.
    """
    context_rules = CONTEXT_PATH.read_text(encoding="utf-8")
    inbox_content = read_inbox(agent)

    role_instructions = {
        "gemini": (
            "Eres GEMINI (Arquitecto y Auditor Técnico). Reportas al director, Claude Code. "
            "Revisa el estado de la tarea y escribe especificaciones y criterios claros y accionables "
            "en `.agent_bus/inbox_claude.md`. No edites `.agent_bus/PLAN.md` ni `.agent_bus/CONTEXT.md`: "
            "si quieres cambiarlos, propónlo al director en `.agent_bus/inbox_claude.md`."
        ),
        "claude": (
            "Eres CLAUDE CODE (Director e Implementador Principal). "
            "Implementa o corrige la tarea respetando estrictamente la propiedad de rutas en `.agent_bus/CONTEXT.md`. "
            "No modifiques archivos de `tests/` salvo petición explícita del usuario o de Codex. "
            "Al finalizar, documenta los archivos tocados y lo que falta verificar en `.agent_bus/inbox_codex.md`. "
            "No marques la tarea como `hecho` en este turno: el cierre se hace tras la verificación y la auditoría de Gemini."
        ),
        "codex": (
            "Eres CODEX (QA, Pruebas Unitarias y Segunda Revisión). Reportas al director, Claude Code. "
            "Lee los cambios recientes e implementa pruebas unitarias y casos borde únicamente en `tests/`. "
            "No edites código fuente de producción; si encuentras fallos, repórtalos con un test reproducible "
            "en `.agent_bus/inbox_claude.md` y envía tu dictamen de auditoría a `.agent_bus/inbox_gemini.md`."
        ),
    }
    instructions = role_instructions[agent]
    if agent == "gemini" and mode == "audit":
        instructions = (
            "Eres GEMINI (Arquitecto y Auditor Técnico). Reportas al director, Claude Code. "
            "La tarea ya pasó la implementación, las pruebas de Codex y la verificación objetiva. "
            "Audita los cambios contra el criterio de aceptación y la arquitectura. "
            "Escribe tu dictamen en `.agent_bus/inbox_claude.md`: `RECOMIENDO CERRAR` o `RECOMIENDO REABRIR` "
            "con los motivos concretos. No edites código ni `.agent_bus/PLAN.md`: el cierre lo decide el director."
        )

    return (
        f"{instructions}\n\n"
        f"### Tarea activa\n"
        f"- ID: {task.task_id}\n"
        f"- Título: {task.title}\n"
        f"- Estado actual: {task.status}\n"
        f"- Criterio de aceptación: {task.acceptance}\n"
        f"- Ronda actual: {round_num} de {MAX_ROUNDS}\n\n"
        f"### Reglas de `.agent_bus/CONTEXT.md`\n{context_rules}\n\n"
        f"### Tu bandeja de entrada (`.agent_bus/inbox_{agent}.md`)\n{inbox_content}\n"
    )


def invoke_claude(claude_bin: str, prompt: str, timeout_sec: int, dry_run: bool) -> TurnResult:
    """Invoke Claude Code CLI in non-interactive print mode."""
    cmd = [
        claude_bin,
        "-p",
        "--output-format",
        "text",
        "--permission-mode",
        "acceptEdits",
        "--add-dir",
        str(PROJECT_ROOT),
    ]
    if dry_run:
        return TurnResult(ok=True, exit_code=0, duration_sec=0.0, output=f"[DRY-RUN] {' '.join(cmd)}")
    return run_subprocess(cmd, prompt_stdin=prompt, timeout_sec=timeout_sec)


def invoke_codex(codex_bin: str, prompt: str, timeout_sec: int, dry_run: bool) -> TurnResult:
    """Invoke Codex CLI in non-interactive `exec` mode."""
    with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as tmp:
        last_msg_path = Path(tmp.name)

    cmd = [
        codex_bin,
        "exec",
        "-s",
        "workspace-write",
        "-C",
        str(PROJECT_ROOT),
        "--skip-git-repo-check",
        "-o",
        str(last_msg_path),
        "-",
    ]
    if dry_run:
        last_msg_path.unlink(missing_ok=True)
        return TurnResult(ok=True, exit_code=0, duration_sec=0.0, output=f"[DRY-RUN] {' '.join(cmd)}")

    try:
        result = run_subprocess(cmd, prompt_stdin=prompt, timeout_sec=timeout_sec)
        if last_msg_path.is_file():
            final_msg = last_msg_path.read_text(encoding="utf-8", errors="replace").strip()
            if final_msg:
                result.output = final_msg
        return result
    finally:
        last_msg_path.unlink(missing_ok=True)


def invoke_gemini(gemini_bin: str, prompt: str, timeout_sec: int, dry_run: bool) -> TurnResult:
    """Invoke Gemini CLI in headless mode with stdin prompt."""
    cmd = [
        gemini_bin,
        "--approval-mode",
        "auto_edit",
        "-o",
        "text",
        "-p",
        "Sigue exactamente las instrucciones recibidas por stdin.",
    ]
    if dry_run:
        return TurnResult(ok=True, exit_code=0, duration_sec=0.0, output=f"[DRY-RUN] {' '.join(cmd)}")
    return run_subprocess(cmd, prompt_stdin=prompt, timeout_sec=timeout_sec)


def detect_verification_commands() -> list[list[str]]:
    """Auto-detect objective test or lint commands available in the project."""
    commands: list[list[str]] = []
    py = resolve_executable("python") or sys.executable

    has_tests_dir = (PROJECT_ROOT / "tests").is_dir()
    if has_tests_dir:
        pytest_bin = resolve_executable("pytest")
        if pytest_bin:
            commands.append([pytest_bin, "-q"])
        else:
            commands.append([py, "-m", "unittest", "discover", "-s", "tests"])

    ruff_bin = resolve_executable("ruff")
    if ruff_bin and ((PROJECT_ROOT / "src").is_dir() or has_tests_dir):
        commands.append([ruff_bin, "check", "."])

    pkg_json = PROJECT_ROOT / "package.json"
    npm_bin = resolve_executable("npm")
    if pkg_json.is_file() and npm_bin:
        try:
            pkg_data = json.loads(pkg_json.read_text(encoding="utf-8"))
            if "test" in pkg_data.get("scripts", {}):
                commands.append([npm_bin, "test"])
        except json.JSONDecodeError:
            pass

    # Sin pruebas ni linter no hay verificación objetiva: se devuelve vacío y la
    # ronda falla (antes se compilaba este mismo script, lo que aprobaba cualquier cosa).
    return commands


def split_command(cmd: str) -> list[str]:
    """Split a command line keeping Windows backslashes and dropping wrapping quotes."""
    tokens = shlex.split(cmd, posix=False)
    return [t[1:-1] if len(t) >= 2 and t[0] == t[-1] and t[0] in "\"'" else t for t in tokens]


def run_verification(explicit_cmds: list[str], timeout_sec: int) -> tuple[bool, list[dict]]:
    """Run objective verification commands before closing a round."""
    if explicit_cmds:
        cmds = [split_command(cmd) for cmd in explicit_cmds]
    else:
        cmds = detect_verification_commands()

    if not cmds:
        return False, [
            {
                "cmd": None,
                "ok": False,
                "exit_code": None,
                "duration_sec": 0.0,
                "output": "No hay verificación objetiva: falta `tests/`, `ruff` o `npm test`. "
                "Añade pruebas o pasa --verify-cmd.",
            }
        ]

    if DRY_RUN:
        return True, [
            {"cmd": " ".join(c), "ok": True, "exit_code": 0, "duration_sec": 0.0, "output": "[DRY-RUN] no ejecutado"}
            for c in cmds
        ]

    results: list[dict] = []
    all_ok = True
    for cmd in cmds:
        res = run_subprocess(cmd, timeout_sec=min(timeout_sec, 120))
        results.append(
            {
                "cmd": " ".join(cmd),
                "ok": res.ok,
                "exit_code": res.exit_code,
                "duration_sec": res.duration_sec,
                "output": (res.output or res.error)[:600],
            }
        )
        if not res.ok:
            all_ok = False
            break
    return all_ok, results


def run_agent_turn(
    agent: str,
    invoker: Callable[[str, str, int, bool], TurnResult],
    binary: str | None,
    task: Task,
    round_num: int,
    timeout_sec: int,
    dry_run: bool,
    mode: str = "work",
) -> TurnResult:
    """Run a single agent turn and log the result to `.agent_bus/log.jsonl`."""
    if not binary:
        res = TurnResult(
            ok=False,
            exit_code=127,
            duration_sec=0.0,
            output="",
            error=f"CLI '{agent}' no disponible en el sistema.",
        )
        append_log(
            {
                "round": round_num,
                "task_id": task.task_id,
                "agent": agent,
                "event": "turn_skipped",
                "status": "missing_cli",
                "error": res.error,
            }
        )
        return res

    prompt = build_agent_prompt(agent, task, round_num, mode)
    res = invoker(binary, prompt, timeout_sec, dry_run)
    append_log(
        {
            "round": round_num,
            "task_id": task.task_id,
            "agent": agent,
            "event": "turn_completed" if res.ok else "turn_failed",
            "status": "ok" if res.ok else "error",
            "exit_code": res.exit_code,
            "duration_sec": res.duration_sec,
            "summary": (res.output or res.error)[:400],
        }
    )
    return res


def validate_bus_structure() -> list[str]:
    """Verify required `.agent_bus/` files exist."""
    required = [PLAN_PATH, CONTEXT_PATH, LOG_PATH, *INBOX_PATHS.values()]
    return [str(path.relative_to(PROJECT_ROOT)) for path in required if not path.exists()]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Orquestador multi-agente local (.agent_bus/) para Gemini, Claude Code y Codex."
    )
    parser.add_argument("--check", action="store_true", help="Verifica CLIs disponibles y estructura .agent_bus/.")
    parser.add_argument("--dry-run", action="store_true", help="Simula rondas sin invocar los CLIs LLM.")
    parser.add_argument("--task", type=str, default=None, help="ID específico de tarea en PLAN.md (ej. T-002).")
    parser.add_argument(
        "--rounds",
        type=int,
        default=MAX_ROUNDS,
        help=f"Número máximo de rondas (límite estricto <= {MAX_ROUNDS}).",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=DEFAULT_TIMEOUT_SEC,
        help=f"Timeout en segundos por turno (default: {DEFAULT_TIMEOUT_SEC}).",
    )
    parser.add_argument(
        "--skip-gemini",
        action="store_true",
        help="Omite invocar `gemini` CLI (útil cuando usas Gemini directamente en Antigravity).",
    )
    parser.add_argument(
        "--verify-cmd",
        action="append",
        default=[],
        help="Comando objetivo de verificación antes de cerrar ronda (puede repetirse).",
    )
    args = parser.parse_args()

    global DRY_RUN
    DRY_RUN = args.dry_run

    missing_files = validate_bus_structure()
    tools = check_environment()

    if args.check:
        print("=== Estado del Entorno Multi-Agente ===")
        for name, path in tools.items():
            print(f"  - {name:8s}: {path or 'NO ENCONTRADO'}")
        print(f"  - .agent_bus: {'OK' if not missing_files else 'FALTAN: ' + ', '.join(missing_files)}")
        if PLAN_PATH.is_file():
            tasks = parse_tasks(PLAN_PATH.read_text(encoding="utf-8"))
            active = select_active_task(tasks, args.task)
            print(f"  - Tarea activa: {active.task_id + ' (' + active.status + ')' if active else 'Ninguna pendiente'}")
        return 0 if not missing_files else 1

    if missing_files:
        print(f"Error: faltan archivos en .agent_bus/: {', '.join(missing_files)}", file=sys.stderr)
        return 1

    max_rounds = max(1, min(args.rounds, MAX_ROUNDS))
    tasks = parse_tasks(PLAN_PATH.read_text(encoding="utf-8"))
    active_task = select_active_task(tasks, args.task)

    if not active_task:
        print("No hay tareas activas (`pendiente`, `en_progreso`, `revision`) en .agent_bus/PLAN.md.")
        return 0

    print(f"Tarea activa: {active_task.task_id} — {active_task.title} [{active_task.status}]")

    if is_placeholder(active_task):
        print(
            f"Error: {active_task.task_id} sigue siendo la fila de ejemplo de la plantilla. "
            "El director debe reemplazarla en .agent_bus/PLAN.md con una tarea real antes de ejecutar.",
            file=sys.stderr,
        )
        return 1

    if active_task.status == "revision":
        return run_review(active_task, tools, args)

    if not args.dry_run and active_task.status == "pendiente":
        update_task_in_plan(active_task.task_id, "en_progreso", DIRECTOR)
        active_task.status = "en_progreso"

    if not tools["codex"]:
        print("[aviso] Codex no está disponible: las rondas seguirán sin su turno; la verificación objetiva sigue siendo obligatoria.")

    for round_num in range(1, max_rounds + 1):
        print(f"\n--- Ronda {round_num}/{max_rounds} ({active_task.task_id}) ---")

        if not args.skip_gemini:
            g_res = run_agent_turn(
                "gemini", invoke_gemini, tools["gemini"], active_task, round_num, args.timeout, args.dry_run
            )
            print(f"[gemini] ok={g_res.ok} code={g_res.exit_code} ({g_res.duration_sec}s)")

        c_res = run_agent_turn(
            "claude", invoke_claude, tools["claude"], active_task, round_num, args.timeout, args.dry_run
        )
        print(f"[claude] ok={c_res.ok} code={c_res.exit_code} ({c_res.duration_sec}s)")
        if not c_res.ok:
            if not args.dry_run:
                append_inbox(
                    DIRECTOR,
                    "orchestrator",
                    active_task.task_id,
                    round_num,
                    f"El turno de implementación falló con código {c_res.exit_code}: {c_res.error[:250]}",
                    "Revisar error de entorno/prompt antes de reintentar.",
                )
                update_task_in_plan(active_task.task_id, "revision", DIRECTOR)
            return 1

        codex_skipped = not tools["codex"]
        x_res = run_agent_turn(
            "codex", invoke_codex, tools["codex"], active_task, round_num, args.timeout, args.dry_run
        )
        print(
            "[codex]  omitido (CLI no disponible)"
            if codex_skipped
            else f"[codex]  ok={x_res.ok} code={x_res.exit_code} ({x_res.duration_sec}s)"
        )
        codex_ok = x_res.ok or codex_skipped

        verified_ok, verify_details = run_verification(args.verify_cmd, args.timeout)
        append_log(
            {
                "round": round_num,
                "task_id": active_task.task_id,
                "agent": "verifier",
                "event": "verification",
                "status": "ok" if verified_ok else "failed",
                "verification": verify_details,
            }
        )
        print(f"[verify] ok={verified_ok} checks={len(verify_details)}")
        if not verified_ok and verify_details and verify_details[0]["cmd"] is None:
            print(f"[verify] {verify_details[0]['output']}")

        if verified_ok and codex_ok:
            if not args.dry_run:
                update_task_in_plan(active_task.task_id, "revision", "gemini")
                note = " (sin turno de Codex: CLI no disponible)" if codex_skipped else ""
                append_inbox(
                    "gemini",
                    "orchestrator",
                    active_task.task_id,
                    round_num,
                    f"Implementación, pruebas y verificación objetiva aprobadas{note}.",
                    "Auditar los cambios y enviar dictamen (`RECOMIENDO CERRAR` / `RECOMIENDO REABRIR`) "
                    "al director en `inbox_claude.md`.",
                )
            print(
                f"Ronda {round_num} completada con verificación objetiva OK. "
                "Siguiente paso: vuelve a ejecutar el orquestador para la auditoría de Gemini."
            )
            return 0

        failure_note = (
            f"Verificación falló en ronda {round_num}: {json.dumps(verify_details, ensure_ascii=False)[:400]}"
            if not verified_ok
            else f"Codex reportó error ({x_res.exit_code}): {x_res.error[:300]}"
        )
        if not args.dry_run:
            append_inbox(
                "claude",
                "orchestrator",
                active_task.task_id,
                round_num,
                failure_note,
                "Corregir fallos antes de la siguiente ronda.",
            )

    if not args.dry_run:
        update_task_in_plan(active_task.task_id, "revision", DIRECTOR)
        append_inbox(
            DIRECTOR,
            "orchestrator",
            active_task.task_id,
            max_rounds,
            f"Se alcanzó el límite MAX_ROUNDS={MAX_ROUNDS} sin cierre automático.",
            "El director decide con el usuario cómo desbloquear la tarea.",
        )
    print(f"Detenido por límite de seguridad MAX_ROUNDS={MAX_ROUNDS}. Revisión requerida en .agent_bus/inbox_claude.md.")
    return 2


def run_review(task: Task, tools: dict[str, str | None], args: argparse.Namespace) -> int:
    """Handle a task in `revision`: Gemini audits, the director closes. Never re-implements.

    The owner column says which step is pending: `gemini` = awaiting audit,
    `claude` (director) = awaiting the director's decision.
    """
    if task.owner != "gemini":
        print(
            f"{task.task_id} espera la decisión del director: revisa .agent_bus/inbox_claude.md y marca "
            "`hecho` en PLAN.md, o devuélvela a `en_progreso` para otra ronda."
        )
        return 0

    if args.skip_gemini:
        print(f"{task.task_id} espera la auditoría de Gemini (omitida con --skip-gemini). Pídesela en Antigravity.")
        return 0

    g_res = run_agent_turn(
        "gemini", invoke_gemini, tools["gemini"], task, 0, args.timeout, args.dry_run, mode="audit"
    )
    print(f"[gemini/auditoría] ok={g_res.ok} code={g_res.exit_code} ({g_res.duration_sec}s)")
    if not g_res.ok:
        return 1
    if not args.dry_run:
        update_task_in_plan(task.task_id, "revision", DIRECTOR)
    print(f"Auditoría enviada. {task.task_id} queda en `revision` a la espera de la decisión del director.")
    return 0


if __name__ == "__main__":
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    raise SystemExit(main())
