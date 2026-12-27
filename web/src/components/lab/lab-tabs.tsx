import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [["/lab", "Batter v bowler"], ["/lab/teams", "Team v team"]] as const;

/** The two halves of the What If Lab. */
export function LabTabs({ active }: { active: (typeof TABS)[number][0] }) {
  return (
    <nav aria-label="What If Lab" className="flex border-b">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={href === active ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-4 py-3 font-mono text-xs uppercase",
            href === active ? "border-signal font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
