import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * useState that survives page refreshes via localStorage. Control state only —
 * never for fetched data or transient UI (loading/error). `key` must be namespaced
 * per panel (e.g. 'journals.buyCity'); a corrupt entry falls back to `initial`.
 */
export function usePersistedState<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(`vibe-market:${key}`);
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(`vibe-market:${key}`, JSON.stringify(value));
    } catch {
      // storage cheio/indisponível: a página segue funcionando sem memória
    }
  }, [key, value]);
  return [value, setValue];
}
