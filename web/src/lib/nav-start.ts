/** Where the latest in-site navigation is heading, from instrumentation-client.ts (which
 * Next tells) to NavigationNudge (which may mount a moment after the first click). */
export const NAV_EVENT = "gully:nav";
export const nav: { to: string | null; back: boolean } = { to: null, back: false };

/** One spelling per address (path and query, no #part), so two can be compared. */
export const addressOf = (path: string, query: string) => `${path}?${new URLSearchParams(query)}`;
