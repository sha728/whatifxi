import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Section } from "@/components/blocks";
import { pageMeta } from "@/lib/site";

export const metadata: Metadata = pageMeta({
  title: "Terms and privacy",
  description: "The terms for using What If XI, the licences its cricket data comes under, and what the site stores about you (very little).",
  path: "/terms",
});

const P = ({ children }: { children: React.ReactNode }) => <p className="max-w-3xl text-[0.9375rem] leading-relaxed text-foreground/85">{children}</p>;
const A = (props: React.ComponentProps<"a">) => <a className="underline underline-offset-4 hover:text-signal" {...props} />;

export default function Terms() {
  let n = 0;
  return (
    <div className="space-y-14">
      <PageHeader kicker="Legal" title="Terms and privacy" sub="Last updated 15 December 2026." />

      <Section n={++n} title="Using the site">
        <div className="space-y-4">
          <P>
            What If XI is free and needs no account. The statistics are counted with care but come with no guarantee:
            they can differ from official records (see <Link className="underline underline-offset-4 hover:text-signal" href="/methodology">How the numbers work</Link>),
            so check anything that matters against an official source.
          </P>
          <P>
            The games are for fun: no money, prizes or real teams are involved. Keep the names you choose for auction
            rooms and the XI leaderboard decent; offensive ones are removed.
          </P>
          <P>
            What If XI is not connected with the ICC, the BCCI, the IPL or any team or player.
          </P>
        </div>
      </Section>

      <Section n={++n} title="The data and its licences">
        <P>
          Ball-by-ball data from <A href="https://cricsheet.org/">Cricsheet</A> under the <A href="https://cricsheet.org/licensing/">Open Data Commons Attribution License</A>;
          names from Wikidata (CC0); player details from Wikipedia (CC BY-SA 4.0). You may quote figures from the site with a link back.
          Automated use is welcome within the terms in <A href="/robots.txt">robots.txt</A>: search and AI answers yes, training AI models no.
        </P>
      </Section>

      <Section n={++n} title="Privacy">
        <div className="space-y-4">
          <P>
            The site sets one cookie, which remembers whether you are browsing men&apos;s or women&apos;s cricket. Your theme,
            sound settings, recent searches and your seats in auction rooms are kept in your own browser&apos;s storage and never sent anywhere.
          </P>
          <P>
            What you choose to send is stored: the nickname and picks of an XI you enter on the leaderboard, the names and
            bids in an auction room, and the text of a data report. Reports ask for no name or email; to stop abuse, the
            sender&apos;s internet address is kept only as a salted one-way hash, which cannot be turned back into the address.
          </P>
          <P>
            The site runs no visitor-tracking code; visits are counted by the company that hosts it. There is no advertising and nothing is sold or shared.
          </P>
        </div>
      </Section>

      <Section n={++n} title="Questions">
        <P>
          See <Link className="underline underline-offset-4 hover:text-signal" href="/contact">Contact</Link>.
        </P>
      </Section>
    </div>
  );
}
