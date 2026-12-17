// P7 device bundle: scripts/serve-static.mjs must answer HTTP Range requests (iOS Safari seeks video with them).
// Runs the real script on a spare localhost port against a temp folder, with Node http. No network beyond 127.0.0.1.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const BODY = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

let dir = "";
let child: ChildProcess | null = null;
let port = 0;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

function get(p: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "GET", headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function waitUp(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try { await get("/index.html"); return; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error("server did not start");
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "p7-range-"));
  fs.writeFileSync(path.join(dir, "clip.mp4"), BODY);
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>t</title>");
  port = await freePort();
  child = spawn(process.execPath, [path.join(WEB, "scripts/serve-static.mjs"), dir], {
    cwd: WEB, env: { ...process.env, PORT: String(port) }, stdio: "ignore",
  });
  await waitUp();
});

afterAll(() => {
  child?.kill();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

describe("serve-static Range support", () => {
  it("full GET advertises Accept-Ranges and the mp4 type", async () => {
    const r = await get("/clip.mp4");
    expect(r.status).toBe(200);
    expect(r.headers["accept-ranges"]).toBe("bytes");
    expect(r.headers["content-type"]).toBe("video/mp4");
    expect(r.body.equals(BODY)).toBe(true);
  });

  it("bytes=0-99 gives 206 with the exact slice and Content-Range", async () => {
    const r = await get("/clip.mp4", { Range: "bytes=0-99" });
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe("bytes 0-99/1000");
    expect(r.headers["content-length"]).toBe("100");
    expect(r.headers["content-type"]).toBe("video/mp4");
    expect(r.body.equals(BODY.subarray(0, 100))).toBe(true);
  });

  it("open-ended and suffix ranges", async () => {
    const open = await get("/clip.mp4", { Range: "bytes=900-" });
    expect(open.status).toBe(206);
    expect(open.headers["content-range"]).toBe("bytes 900-999/1000");
    expect(open.body.equals(BODY.subarray(900))).toBe(true);
    const suffix = await get("/clip.mp4", { Range: "bytes=-10" });
    expect(suffix.status).toBe(206);
    expect(suffix.headers["content-range"]).toBe("bytes 990-999/1000");
    const big = await get("/clip.mp4", { Range: "bytes=-5000" });
    expect(big.status).toBe(206);
    expect(big.headers["content-range"]).toBe("bytes 0-999/1000");
  });

  it("end past the file is clamped to the last byte", async () => {
    const r = await get("/clip.mp4", { Range: "bytes=990-5000" });
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe("bytes 990-999/1000");
  });

  it("start past the end is 416 with the size", async () => {
    const r = await get("/clip.mp4", { Range: "bytes=1000-1010" });
    expect(r.status).toBe(416);
    expect(r.headers["content-range"]).toBe("bytes */1000");
  });

  it("reversed (invalid) and multi-range headers are ignored: whole file, 200", async () => {
    const reversed = await get("/clip.mp4", { Range: "bytes=50-10" });
    expect(reversed.status).toBe(200);
    expect(reversed.body.length).toBe(1000);
    const multi = await get("/clip.mp4", { Range: "bytes=0-9,20-29" });
    expect(multi.status).toBe(200);
    expect(multi.body.length).toBe(1000);
  });

  it("a malformed percent escape gets 400 and the server keeps answering", async () => {
    const bad = await get("/%E0%A4%A");
    expect(bad.status).toBe(400);
    const ok = await get("/index.html");
    expect(ok.status).toBe(200);
  });
});
