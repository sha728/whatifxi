/* Webpack loader: a small correction to the React bundled inside Next 15 (next.config.ts).
 *
 * While taking over the server's page, React can reach an element (<main>, say) whose
 * content is still arriving. It waits, then starts that element again, but without
 * stepping back to it, so it looks for a second <main>, finds none, throws error 418
 * ("the HTML didn't match") and redraws the whole page. It depends on timing: about 1%
 * of loads, on any page.
 *
 * <main> and other elements: the React in Next 16.5 steps back; case 5 is that code.
 * <head>: React keeps it apart (case 27) and saves its place in the page on the way in, so
 * restarting it saved the wrong place and <body> was then looked for inside <head>. Case 27
 * goes back to the saved place first. This part is ours, not React's.
 *
 * After upgrading to Next 16, look at replaySuspendedUnitOfWork in its React. If it calls
 * popToNextHostParent, the first part is built in; keep the second until <head> is handled
 * there too, then delete this file and the rule in next.config.ts. If Next changes the lines
 * below, the build stops here: check the same function. */
const BEFORE = /(case 5:\s*resetHooksOnUnwind\(next\);)(\s*default:\s*unwindInterruptedWork\(current, next\))/g;
const STEP_BACK = `
      if (next === hydrationParentFiber) {
        if (isHydrating) {
          popToNextHostParent(next);
          if (next.tag === 5 && next.stateNode != null) nextHydratableInstance = next.stateNode;
        } else {
          popToNextHostParent(next);
          isHydrating = true;
        }
      }
    case 27:
      if (next === hydrationParentFiber && isHydrating && next.tag === 27 && isSingletonScope(next.type)) {
        popToNextHostParent(next);
        nextHydratableInstance = previousHydratableOnEnteringScopedSingleton;
      }`;

module.exports = function reactReplayFix(source) {
  const found = source.match(BEFORE)?.length ?? 0;
  if (found !== 1) throw new Error(`react-replay-fix: expected one place to correct in React, found ${found}. See web/react-replay-fix.cjs.`);
  return source.replace(BEFORE, (_, a, b) => a + STEP_BACK + b);
};
