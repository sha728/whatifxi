import { CaretDownIcon } from "@phosphor-icons/react/ssr";

/** A deeper part of the profile, closed until asked for. Its content is in the page all
 * the same, so find-in-page and search engines see it; SectionNav opens it from its link. */
export function More({ id, title, about, children }: { id: string; title: string; about: string; children: React.ReactNode }) {
  return (
    <details id={id} className="group/more scroll-mt-28 border-b">
      <summary className="flex cursor-pointer items-center gap-4 py-4 marker:content-none hover:text-signal [&::-webkit-details-marker]:hidden">
        <h2 className="font-display text-2xl leading-none font-bold uppercase">{title}</h2>
        <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{about}</span>
        <CaretDownIcon className="size-5 shrink-0 transition-transform group-open/more:rotate-180" />
      </summary>
      <div className="space-y-12 pt-4 pb-10">{children}</div>
    </details>
  );
}
