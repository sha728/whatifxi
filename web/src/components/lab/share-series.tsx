"use client";

import { CheckIcon, ShareNetworkIcon } from "@phosphor-icons/react";
import { useState } from "react";

/** Sends the series on: the phone's own share sheet, or the link copied. */
export function ShareSeries({ text }: { text: string }) {
  const [said, setSaid] = useState("");
  async function share() {
    const url = window.location.href;
    if (typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches) {
      // Closing the sheet without sharing is an error to the browser, not to us.
      return navigator.share({ title: text, text, url }).catch(() => {});
    }
    try {
      await navigator.clipboard.writeText(url);
      setSaid("Link copied");
    } catch {
      setSaid("Copy the address above");
    }
    setTimeout(() => setSaid(""), 2500);
  }
  return (
    <button type="button" onClick={share}
      className="tap mt-5 inline-flex h-11 items-center gap-2 border border-signal-foreground/60 px-4 font-mono text-xs uppercase hover:bg-signal-foreground hover:text-signal">
      {said === "Link copied" ? <CheckIcon className="size-4" /> : <ShareNetworkIcon className="size-4" />}
      <span aria-live="polite">{said || "Share this result"}</span>
    </button>
  );
}
