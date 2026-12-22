import { addressOf, nav, NAV_EVENT } from "@/lib/nav-start";

/** Next calls this as every in-site navigation starts: links, router.push, back and forward. */
export function onRouterTransitionStart(href: string, type: "push" | "replace" | "traverse") {
  const to = new URL(href, location.href);
  nav.to = addressOf(to.pathname, to.search);
  nav.back = type === "traverse";
  // After the click is done: an update made during it would wait along with the new page.
  setTimeout(() => window.dispatchEvent(new Event(NAV_EVENT)));
}
