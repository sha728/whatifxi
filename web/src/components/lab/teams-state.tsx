"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useOptimistic, useTransition } from "react";
import { teamsPath, type TeamsState } from "@/lib/lab-teams";

type Value = { now: TeamsState; waiting: boolean; playing: boolean; go: (change: Partial<TeamsState>) => void };
const Ctx = createContext<Value | null>(null);

/** The two sides as last picked, shared by the pickers and the line-ups: a change made while
 * an earlier one is still loading builds on it rather than undoing it. */
export function TeamsProvider({ state, children }: { state: TeamsState; children: React.ReactNode }) {
  const router = useRouter();
  const [waiting, start] = useTransition();
  const [now, setNow] = useOptimistic(state);
  function go(change: Partial<TeamsState>) {
    const to = { ...now, ...change };
    start(() => {
      setNow(to);
      router.push(teamsPath(to), { scroll: false });
    });
  }
  return <Ctx.Provider value={{ now, waiting, playing: waiting && !!now.seed && now.seed !== state.seed, go }}>{children}</Ctx.Provider>;
}

export function useTeams() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTeams needs TeamsProvider");
  return v;
}
