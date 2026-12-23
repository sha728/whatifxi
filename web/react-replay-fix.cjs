/* Webpack loader: a one-line correction to the React bundled inside Next 15 (next.config.ts).
 *
 * While taking over the server's page, React can reach an element (<main>, say) whose
 * content is still arriving. It waits, then starts that element again, but without
 * stepping back to it, so it looks for a second <main>, finds none, throws error 418
 * ("the HTML didn't match") and redraws the whole page. It depends on timing: about 1%
 * of loads, on any page.
 *
 * The React in Next 16.5 steps back; this is that code. After upgrading to Next 16,
 * delete this file and the rule in next.config.ts. If Next changes the lines below, the
 * build stops here: check replaySuspendedUnitOfWork for popToNextHostParent, and if it
 * is there the correction is built in and this can go. */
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
      }`;

module.exports = function reactReplayFix(source) {
  const found = source.match(BEFORE)?.length ?? 0;
  if (found !== 1) throw new Error(`react-replay-fix: expected one place to correct in React, found ${found}. See web/react-replay-fix.cjs.`);
  return source.replace(BEFORE, (_, a, b) => a + STEP_BACK + b);
};
