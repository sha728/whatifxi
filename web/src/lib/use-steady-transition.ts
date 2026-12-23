import { useEffect, useReducer, useTransition } from "react";

/** Makes a small update every moment while a new page is on its way.
 *
 * The React inside Next 15 can lose its own wake-up call: when the last piece of a page
 * arrives while React is rendering the earlier ones, it never goes back to finish, and the
 * finished page is not shown until something else on screen changes. It happens when the
 * server sends a page in pieces, i.e. while the API is slow. Any update makes React try
 * again. Fixed in the React that Next 16 bundles (pingSuspendedRoot): after that upgrade drop
 * this file, NavigationNudge and instrumentation-client.ts. */
export function useNudge(waiting: boolean) {
  const [, nudge] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(nudge, 200);
    return () => clearInterval(t);
  }, [waiting]);
}

/** useTransition that can't get stuck. NavigationNudge already covers every change of
 * address; this is for router.refresh, which has none. Call it from something that stays
 * on screen until the new page shows. */
export function useSteadyTransition() {
  const [pending, start] = useTransition();
  useNudge(pending);
  return start;
}
