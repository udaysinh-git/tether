// stdio <-> HTTP bridge. Agents launch `tether` as a stdio MCP server; this
// starts the shared host if it isn't running and forwards every message to it,
// so Claude Code, Codex and others all reach the same browsers.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { loadConfig, HOME } from "./config.js";

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), "cli.js");

export async function health(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export async function ensureDaemon(cfg) {
  if (await health(cfg.port)) return true;
  const logFile = fs.openSync(path.join(HOME, "host.log"), "a");
  const child = spawn(process.execPath, [CLI, "serve"], { detached: true, stdio: ["ignore", logFile, logFile], windowsHide: true });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 150));
    if (await health(cfg.port)) return true;
  }
  return false;
}

// tools: "all" gives the agent every tool up front; anything else is the
// default, where the less common groups load on demand.
export async function runShim({ tools = "" } = {}) {
  const cfg = loadConfig();
  let groups = []; // tool groups this agent has loaded, restored after a host restart
  const endpoint = `http://127.0.0.1:${cfg.port}/mcp`;
  let sessionId = null;
  let protocolVersion = null;
  let initMsg = null;
  let initDone;
  const initialized = new Promise((r) => (initDone = r));

  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
  const fail = (msg, text) => {
    if (msg.id !== undefined) out({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: text } });
  };

  async function post(msg, signal) {
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${cfg.key}` };
    if (sessionId) headers["mcp-session-id"] = sessionId;
    if (protocolVersion) headers["mcp-protocol-version"] = protocolVersion;
    headers["x-tether-stream"] = "1";
    if (tools === "all") headers["x-tether-tools"] = "all";
    if (groups.length) headers["x-tether-groups"] = groups.join(",");
    return fetch(endpoint, { method: "POST", headers, body: JSON.stringify(msg), signal });
  }

  const relay = (m) => {
    out(m);
    // The host marks a result when the call changed which tools exist (a
    // group was loaded). It has no stream to this client to say so itself,
    // so the notification is sent from here.
    const meta = m?.result?._meta;
    if (meta?.["tether/toolsChanged"]) {
      if (Array.isArray(meta["tether/groups"])) groups = meta["tether/groups"].filter((g) => g !== "core");
      listChanged();
    }
  };

  // Requests still waiting for their reply, by id, so one the agent cancels
  // (it timed out) stops waiting: the host sends no reply to it.
  const open = new Map();

  async function forward(msg, retried = false) {
    let res;
    const ac = new AbortController();
    if (msg.id !== undefined && msg.method) open.set(msg.id, ac);
    try {
      try {
        res = await post(msg, ac.signal);
      } catch {
        if (ac.signal.aborted) return;
        // Host went away (closed, crashed, idled out). Start it and reopen the session.
        if (!retried && (await ensureDaemon(cfg)) && (await reinit())) return forward(msg, true);
        return fail(msg, "Tether host is not reachable.");
      }
      if (res.status === 404 && sessionId && !retried) {
        if (await reinit()) {
          await res.body?.cancel().catch(() => {});
          return forward(msg, true);
        }
      }
      if (res.status === 202) return;
      const type = res.headers.get("content-type") || "";
      if (!res.ok) return fail(msg, `Tether host error ${res.status}: ${(await res.text()).slice(0, 200)}`);
      if (type.includes("text/event-stream")) {
        // Pass each event on as it arrives: progress comes before the result.
        const dec = new TextDecoder();
        let buf = "";
        const take = (ev) => {
          const data = ev.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
          if (data.trim()) relay(JSON.parse(data));
        };
        try {
          for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            for (let m; (m = /\r?\n\r?\n/.exec(buf)); ) { take(buf.slice(0, m.index)); buf = buf.slice(m.index + m[0].length); }
          }
        } catch (e) {
          if (!ac.signal.aborted) throw e;
          return;
        }
        if (buf.trim()) take(buf);
      } else {
        const body = await res.text();
        if (body.trim()) {
          const data = JSON.parse(body);
          for (const m of Array.isArray(data) ? data : [data]) relay(m);
        }
      }
      return res;
    } finally {
      if (open.get(msg.id) === ac) open.delete(msg.id);
    }
  }

  const listChanged = () => out({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });

  async function reinit() {
    if (!initMsg) return false;
    sessionId = null;
    try {
      const r = await post(initMsg);
      if (!r.ok) return false;
      sessionId = r.headers.get("mcp-session-id");
      await r.text();
      await post({ jsonrpc: "2.0", method: "notifications/initialized" });
      return true;
    } catch {
      return false;
    }
  }

  await ensureDaemon(cfg);

  const rl = readline.createInterface({ input: process.stdin });
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.method === "initialize") {
      initMsg = msg;
      try {
        const res = await post(msg);
        sessionId = res.headers.get("mcp-session-id");
        const body = await res.text();
        // A stream (one event holding the reply) or plain JSON.
        const data = JSON.parse((res.headers.get("content-type") || "").includes("text/event-stream") ? body.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n") : body);
        protocolVersion = data?.result?.protocolVersion || null;
        out(data);
      } catch (e) {
        fail(msg, "Could not start the Tether host. Run `tether serve` to see why.");
      }
      initDone();
      return;
    }
    await initialized;
    const sent = forward(msg).catch((e) => fail(msg, String(e?.message || e)));
    // The agent gave up on a request: the host drops it without a reply,
    // so stop waiting for one once the host has the cancel.
    if (msg.method === "notifications/cancelled") sent.then(() => open.get(msg.params?.requestId)?.abort());
  });

  const bye = async () => {
    if (sessionId) {
      try {
        await fetch(endpoint, { method: "DELETE", headers: { "mcp-session-id": sessionId, authorization: `Bearer ${cfg.key}` }, signal: AbortSignal.timeout(1000) });
      } catch {}
    }
    process.exit(0);
  };
  rl.on("close", bye);
  process.on("SIGINT", bye);
  process.on("SIGTERM", bye);
}
