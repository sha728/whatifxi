import { useEffect, useReducer, useTransition } from "react";

/** useTransition for router.push and router.refresh that can't get stuck.
 *
 * The React inside Next 15 can lose its own wake-up call: when the last piece of a page
 * arrives while React is rendering the earlier ones, it never goes back to finish, and the
 * finished page is not shown until something else on screen changes. It happens when the
 * server sends a page in pieces, i.e. while the API is slow. Any update makes React try
 * again, so this makes a small one until the new page is up. Fixed in the React that Next 16
 * bundles (pingSuspendedRoot): drop this for plain useTransition after that upgrade.
 *
 * Call it from something that stays on screen until the new page shows. */
export function useSteadyTransition() {
  const [pending, start] = useTransition();
  const [, nudge] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(nudge, 200);
    return () => clearInterval(t);
  }, [pending]);
  return start;
}
