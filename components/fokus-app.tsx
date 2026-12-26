"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

type Mode = "focus" | "break";

type Todo = {
  id: string;
  text: string;
  done: boolean;
};

const FOCUS_MS = 25 * 60 * 1000;
const BREAK_MS = 5 * 60 * 1000;
const STORAGE_KEY = "fokus-app.todos.v1";
const EMPTY_TODOS: Todo[] = [];

const MODE_MS: Record<Mode, number> = {
  focus: FOCUS_MS,
  break: BREAK_MS,
};

const todoListeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedTodos: Todo[] = EMPTY_TODOS;

function formatTime(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function parseTodos(raw: string | null): Todo[] {
  if (!raw) return EMPTY_TODOS;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return EMPTY_TODOS;
    const todos = parsed.filter((item): item is Todo => {
      if (!item || typeof item !== "object") return false;
      const todo = item as Partial<Todo>;
      return (
        typeof todo.id === "string" &&
        typeof todo.text === "string" &&
        typeof todo.done === "boolean"
      );
    });
    return todos.length === 0 ? EMPTY_TODOS : todos;
  } catch {
    return EMPTY_TODOS;
  }
}

function emitTodos() {
  cachedRaw = undefined;
  todoListeners.forEach((listener) => listener());
}

function subscribeTodos(listener: () => void) {
  todoListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    todoListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function getTodosSnapshot(): Todo[] {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === cachedRaw) return cachedTodos;
  cachedRaw = raw;
  cachedTodos = parseTodos(raw);
  return cachedTodos;
}

function getServerTodosSnapshot(): Todo[] {
  return EMPTY_TODOS;
}

function writeTodos(next: Todo[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  emitTodos();
}

function subscribeToday() {
  return () => {};
}

function getTodaySnapshot() {
  return new Intl.DateTimeFormat("de-DE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
}

function getServerTodaySnapshot() {
  return "";
}

function subscribeClient() {
  return () => {};
}

function getClientSnapshot() {
  return true;
}

function getServerClientSnapshot() {
  return false;
}

export function FokusApp() {
  const [mode, setMode] = useState<Mode>("focus");
  const [remainingMs, setRemainingMs] = useState(FOCUS_MS);
  const [isRunning, setIsRunning] = useState(false);
  const [draft, setDraft] = useState("");
  const endAtRef = useRef<number | null>(null);
  const remainingRef = useRef(FOCUS_MS);

  const todos = useSyncExternalStore(
    subscribeTodos,
    getTodosSnapshot,
    getServerTodosSnapshot,
  );
  const todayLabel = useSyncExternalStore(
    subscribeToday,
    getTodaySnapshot,
    getServerTodaySnapshot,
  );
  const isClient = useSyncExternalStore(
    subscribeClient,
    getClientSnapshot,
    getServerClientSnapshot,
  );

  const accent = mode === "focus" ? "var(--focus)" : "var(--break)";
  const totalMs = MODE_MS[mode];
  const progress = 1 - remainingMs / totalMs;
  const openCount = todos.filter((todo) => !todo.done).length;

  const radius = 108;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const modeLabel = mode === "focus" ? "Fokus" : "Pause";
  const statusLabel = useMemo(() => {
    if (remainingMs <= 0) {
      return mode === "focus" ? "Fokuszeit vorbei" : "Pause vorbei";
    }
    if (isRunning) {
      return mode === "focus" ? "Konzentriert bleiben" : "Kurz durchatmen";
    }
    return remainingMs === totalMs ? "Bereit" : "Pausiert";
  }, [isRunning, mode, remainingMs, totalMs]);

  useEffect(() => {
    remainingRef.current = remainingMs;
  }, [remainingMs]);

  useEffect(() => {
    document.title = `${formatTime(remainingMs)} · ${modeLabel}`;
  }, [modeLabel, remainingMs]);

  useEffect(() => {
    if (!isRunning) return;

    const tick = () => {
      const left = Math.max(0, (endAtRef.current ?? Date.now()) - Date.now());
      setRemainingMs(left);

      if (left > 0) return;

      const nextMode: Mode = mode === "focus" ? "break" : "focus";
      const nextDuration = MODE_MS[nextMode];
      setIsRunning(false);
      endAtRef.current = null;
      setMode(nextMode);
      setRemainingMs(nextDuration);
      remainingRef.current = nextDuration;
    };

    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [isRunning, mode]);

  function startTimer() {
    if (remainingMs <= 0) return;
    endAtRef.current = Date.now() + remainingRef.current;
    setIsRunning(true);
  }

  function pauseTimer() {
    if (!isRunning) return;
    const left = Math.max(0, (endAtRef.current ?? Date.now()) - Date.now());
    endAtRef.current = null;
    remainingRef.current = left;
    setRemainingMs(left);
    setIsRunning(false);
  }

  function resetTimer(nextMode: Mode = mode) {
    const duration = MODE_MS[nextMode];
    setIsRunning(false);
    endAtRef.current = null;
    remainingRef.current = duration;
    setRemainingMs(duration);
    setMode(nextMode);
  }

  function switchMode(nextMode: Mode) {
    if (nextMode === mode && remainingMs === MODE_MS[nextMode] && !isRunning) {
      return;
    }
    resetTimer(nextMode);
  }

  function addTodo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    writeTodos([{ id: crypto.randomUUID(), text, done: false }, ...todos]);
    setDraft("");
  }

  function toggleTodo(id: string) {
    writeTodos(
      todos.map((todo) =>
        todo.id === id ? { ...todo, done: !todo.done } : todo,
      ),
    );
  }

  function deleteTodo(id: string) {
    writeTodos(todos.filter((todo) => todo.id !== id));
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-8 flex flex-col gap-2 sm:mb-10 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.22em] text-[var(--muted)]">
            Tagesfokus
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Fokus
          </h1>
        </div>
        <p className="text-sm text-[var(--muted)] capitalize">{todayLabel}</p>
      </header>

      <main className="grid flex-1 gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-6">
        <section
          className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-5 shadow-[0_20px_80px_rgba(0,0,0,0.28)] sm:p-8"
          aria-labelledby="timer-heading"
        >
          <div className="mb-6 flex items-center justify-between gap-3">
            <h2 id="timer-heading" className="text-lg font-medium">
              Timer
            </h2>
            <div className="grid grid-cols-2 rounded-full border border-white/10 bg-black/20 p-1 text-sm">
              <button
                type="button"
                onClick={() => switchMode("focus")}
                className={`rounded-full px-3 py-1.5 transition ${
                  mode === "focus"
                    ? "bg-[var(--focus)] text-black"
                    : "text-[var(--muted)] hover:text-white"
                }`}
              >
                Fokus
              </button>
              <button
                type="button"
                onClick={() => switchMode("break")}
                className={`rounded-full px-3 py-1.5 transition ${
                  mode === "break"
                    ? "bg-[var(--break)] text-black"
                    : "text-[var(--muted)] hover:text-white"
                }`}
              >
                Pause
              </button>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <div className="relative grid h-[260px] w-[260px] place-items-center sm:h-[280px] sm:w-[280px]">
              <svg
                className="h-full w-full -rotate-90"
                viewBox="0 0 260 260"
                aria-hidden="true"
              >
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="10"
                />
                <circle
                  cx="130"
                  cy="130"
                  r={radius}
                  fill="none"
                  stroke={accent}
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="transition-[stroke-dashoffset] duration-200"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <p
                  className="font-mono text-5xl font-medium tracking-tight sm:text-6xl"
                  aria-live="polite"
                >
                  {formatTime(remainingMs)}
                </p>
                <p className="mt-2 text-sm text-[var(--muted)]">{statusLabel}</p>
              </div>
            </div>

            <p className="mt-2 text-sm text-[var(--muted)]">
              {mode === "focus" ? "25 Minuten Fokus" : "5 Minuten Pause"}
            </p>

            <div className="mt-6 flex w-full max-w-sm flex-col gap-3 sm:flex-row">
              {isRunning ? (
                <button
                  type="button"
                  onClick={pauseTimer}
                  className="h-12 flex-1 rounded-2xl bg-white text-sm font-medium text-black transition hover:bg-zinc-200"
                >
                  Pausieren
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startTimer}
                  className="h-12 flex-1 rounded-2xl text-sm font-medium text-black transition hover:opacity-90"
                  style={{ background: accent }}
                >
                  Starten
                </button>
              )}
              <button
                type="button"
                onClick={() => resetTimer()}
                className="h-12 rounded-2xl border border-white/10 px-5 text-sm font-medium text-white/90 transition hover:bg-white/5 sm:min-w-[140px]"
              >
                Zurücksetzen
              </button>
            </div>
          </div>
        </section>

        <section
          className="flex min-h-[420px] flex-col rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-5 shadow-[0_20px_80px_rgba(0,0,0,0.28)] sm:p-8"
          aria-labelledby="todos-heading"
        >
          <div className="mb-5 flex items-end justify-between gap-3">
            <div>
              <h2 id="todos-heading" className="text-lg font-medium">
                Aufgaben
              </h2>
              <p className="mt-1 text-sm text-[var(--muted)]">
                {openCount === 0
                  ? "Keine offenen Punkte"
                  : `${openCount} offen`}
              </p>
            </div>
          </div>

          <form onSubmit={addTodo} className="flex gap-2">
            <label className="sr-only" htmlFor="todo-input">
              Neue Aufgabe
            </label>
            <input
              id="todo-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Neue Aufgabe…"
              className="h-12 min-w-0 flex-1 rounded-2xl border border-white/10 bg-black/20 px-4 text-sm outline-none transition placeholder:text-white/30 focus:border-[var(--focus)]"
              autoComplete="off"
            />
            <button
              type="submit"
              className="h-12 shrink-0 rounded-2xl bg-white px-4 text-sm font-medium text-black transition hover:bg-zinc-200"
            >
              Hinzufügen
            </button>
          </form>

          <ul className="mt-5 flex flex-1 flex-col gap-2 overflow-y-auto">
            {!isClient ? (
              <li className="rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-[var(--muted)]">
                Aufgaben werden geladen…
              </li>
            ) : todos.length === 0 ? (
              <li className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-sm text-[var(--muted)]">
                Noch keine Aufgaben. Schreib oben die erste.
              </li>
            ) : (
              todos.map((todo) => (
                <li
                  key={todo.id}
                  className="flex items-center gap-3 rounded-2xl border border-white/8 bg-black/15 px-3 py-3"
                >
                  <button
                    type="button"
                    onClick={() => toggleTodo(todo.id)}
                    aria-pressed={todo.done}
                    aria-label={
                      todo.done
                        ? `${todo.text} als offen markieren`
                        : `${todo.text} abhaken`
                    }
                    className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border transition ${
                      todo.done
                        ? "border-[var(--break)] bg-[var(--break)] text-black"
                        : "border-white/25 hover:border-white/50"
                    }`}
                  >
                    {todo.done ? (
                      <svg
                        viewBox="0 0 16 16"
                        className="h-3.5 w-3.5"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M3.5 8.2 6.4 11l6.1-6.4"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    ) : null}
                  </button>
                  <span
                    className={`min-w-0 flex-1 text-sm leading-6 ${
                      todo.done
                        ? "text-white/35 line-through"
                        : "text-white/90"
                    }`}
                  >
                    {todo.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteTodo(todo.id)}
                    aria-label={`${todo.text} löschen`}
                    className="rounded-xl px-2 py-1 text-xs text-white/40 transition hover:bg-white/5 hover:text-white"
                  >
                    Löschen
                  </button>
                </li>
              ))
            )}
          </ul>
        </section>
      </main>
    </div>
  );
}
