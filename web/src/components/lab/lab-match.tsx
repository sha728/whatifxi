"use client";

import { ArrowRightIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { MatchStage } from "@/components/xi/match-viewer";
import type { FullMatch } from "@/lib/xi";

/** One team v team match on the match viewer (a client component: it takes functions). */
export function LabMatch({ match, format, live, kicker, next }: {
  match: FullMatch; format: string; live: boolean; kicker: string; next?: string;
}) {
  return (
    <MatchStage match={match} format={format} live={live} who={(t) => t} you={null} kicker={kicker}
      after={next && (
        <Button asChild size="lg" className="font-mono uppercase"><Link href={next} rel="nofollow">Next match<ArrowRightIcon /></Link></Button>
      )} />
  );
}
