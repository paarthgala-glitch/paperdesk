// A Dexie liveQuery as a React hook: re-runs when the tables it read change (in this tab or another),
// when deps change, and when the signed-in person changes (each person has their own database).
import { useEffect, useState, useSyncExternalStore } from "react";
import { liveQuery } from "dexie";
import { currentUserId, onUserChange } from "./db";

const subscribeUser = (cb: () => void) => onUserChange(cb);

/** The current person's id (null in local mode / signed out), as React state. */
export function useUserKey(): string | null {
  return useSyncExternalStore(subscribeUser, currentUserId, currentUserId);
}

export function useLive<T>(query: () => Promise<T> | T, deps: unknown[], initial: T): T {
  const user = useUserKey();
  // The value is remembered with the person and deps it belongs to, so a switch never shows the last person's data.
  const [state, setState] = useState<{ user: string | null; deps: unknown[]; value: T; error?: unknown }>({ user, deps, value: initial });
  useEffect(() => {
    const sub = liveQuery(query).subscribe({
      next: (value) => setState({ user, deps, value }),
      error: (error) => setState({ user, deps, value: initial, error }),
    });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, ...deps]);
  const same = state.user === user && state.deps.length === deps.length && state.deps.every((d, i) => Object.is(d, deps[i]));
  if (same && state.error) throw state.error;
  return same ? state.value : initial;
}
