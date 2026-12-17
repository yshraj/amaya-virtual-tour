// HTTP Range header parsing for scripts/serve-static.mjs (RFC 9110 section 14). Pure, no I/O, so the rules can be tested.
// Only a single byte range is served as 206. Anything else (no header, a multi-range set, a syntactically invalid range
// such as "bytes=5-2", or a non-bytes unit) is ignored and the whole file is sent as 200, as the RFC requires.
// An unsatisfiable range (start at or past the end, or a zero-length suffix) gets 416.

/**
 * @param {string | undefined} header the raw Range request header
 * @param {number} size the file size in bytes
 * @returns {{ kind: "full" } | { kind: "partial", start: number, end: number } | { kind: "unsatisfiable" }}
 */
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header ?? "").trim());
  if (!m || (m[1] === "" && m[2] === "")) return { kind: "full" };
  if (m[1] === "") {
    // suffix range: the last N bytes (N larger than the file means the whole file)
    const n = Number(m[2]);
    if (n === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "partial", start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (m[2] !== "" && Number(m[2]) < start) return { kind: "full" }; // invalid syntax: ignore the header
  if (start >= size) return { kind: "unsatisfiable" };
  return { kind: "partial", start, end };
}
