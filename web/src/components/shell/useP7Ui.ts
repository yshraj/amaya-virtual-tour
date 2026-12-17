"use client";

import { useEffect, useState } from "react";
import { p7Flags } from "@/lib/flags";

/**
 * The P7-C1 minimal shell (edge rail) is on with `?p7ui` and off with `?p7=0` (lib/flags.ts). Read after mount, so the server
 * render and the first client render match; the shell appears on the first effect.
 */
export function useP7Ui(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    try { setOn(p7Flags(window.location.search).p7ui); } catch { setOn(false); }
  }, []);
  return on;
}
