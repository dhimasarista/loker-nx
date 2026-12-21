/**
 * In-process "the database changed" signal. The PLC loop calls notifyChange()
 * after it wrote a door state, a command result or the PLC state; the SSE
 * streams of the same process listen and send at once instead of waiting for
 * their next database poll (which stays as the fallback, and is the only path
 * across processes). The signal carries no data: a listener re-reads the
 * database, so a missed or doubled signal can never show a wrong state.
 *
 * The listener set lives on globalThis so that a module loaded twice (dev
 * HMR, a bundle next to an external package) still shares one bus.
 */
type Listener = () => void;

const KEY = Symbol.for("loker.core.changeBus");
type Holder = { [KEY]?: Set<Listener> };

function listeners(): Set<Listener> {
  const holder = globalThis as Holder;
  return (holder[KEY] ??= new Set<Listener>());
}

/** Runs every listener; one that throws never blocks the others or the caller. */
export function notifyChange(): void {
  for (const listener of [...listeners()]) {
    try {
      listener();
    } catch (error) {
      console.error("[loker] change listener failed", error);
    }
  }
}

/** Returns the function that removes the listener again. */
export function onChange(listener: Listener): () => void {
  listeners().add(listener);
  return () => {
    listeners().delete(listener);
  };
}
