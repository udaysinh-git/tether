// 0.7.0 page features: reads across a navigation, pop-up dialogs, tables and
// lists as data, PDFs, phone and network emulation, tab groups.
// Run: npm run build && node test/pages.mjs [--fallback]
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "tether-pages-"));
const PORT = 47894;
const env = { ...process.env, TETHER_HOME: home, TETHER_PORT: String(PORT), TETHER_TOOLS: "all", TETHER_DOWNLOADS: path.join(home, "dl") };
const ok = (c, m) => {
  if (!c) { console.error("FAIL:", m, "\n   last output:", String(globalThis.lastOut || "").slice(0, 900).replace(/\n/g, "\n   ")); process.exitCode = 1; } else console.log("ok  ", m);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TRUSTED = !process.argv.includes("--fallback");
console.log(`-- pages (${TRUSTED ? "debugger" : "page world"})`);

const pages = {
  "/": `<!doctype html><title>Start</title><h1>Start</h1><a href="/later">Go later</a>`,
  "/later": `<!doctype html><title>Later</title><h1>Arrived</h1>`,
  "/dialogs": `<!doctype html><title>Dialogs</title><h1>Dialogs</h1>
<button onclick="alert('Saved it')">Alert</button>
<button onclick="window.c = confirm('Keep going?')">Check</button>
<button onclick="window.d = confirm('Delete this invoice?')">Remove</button>
<button onclick="window.p = prompt('Your name?', 'anon')">Prompt</button>
<button onclick="setTimeout(() => { window.late = confirm('Late one?'); }, 400)">Later</button>
<button onclick="window.t = confirm('Delete all drafts?')">Tidy</button>
<input id="draft" aria-label="Draft" oninput="window.dirty = true">
<script>addEventListener('beforeunload', (e) => { if (window.dirty) { e.preventDefault(); e.returnValue = ''; } });</script>`,
  "/tables": `<!doctype html><title>Tables</title><h1>Orders</h1>
<table id="t1"><caption>Invoices</caption><thead><tr><th>Number</th><th>Date</th><th>Total</th></tr></thead>
<tbody><tr><td><a href="/inv/1">INV-1</a></td><td>2026-01-02</td><td>$10.00</td></tr>
<tr><td><a href="/inv/2">INV-2</a></td><td rowspan="2">2026-02-03</td><td>$20.00</td></tr>
<tr><td><a href="/inv/3">INV-3</a></td><td>$30.00</td></tr>
<tr><td colspan="2">Sum</td><td>$60.00</td></tr></tbody></table>
<div role="grid" aria-label="People"><div role="row"><span role="columnheader">Name</span><span role="columnheader">Role</span></div>
<div role="row"><span role="gridcell">Asha</span><span role="gridcell">Admin</span></div>
<div role="row"><span role="gridcell">Ben</span><span role="gridcell">Viewer</span></div></div>
<h2>Results</h2><ul class="results">
<li class="item"><a class="title" href="/p/1">Blue kettle</a><span class="label">Price</span> <span class="price">$25</span><span class="stock">In stock</span></li>
<li class="item"><a class="title" href="/p/2">Red kettle</a><span class="label">Price</span> <span class="price">$27</span><span class="stock">Sold out</span></li>
<li class="item"><a class="title" href="/p/3">Steel kettle</a><span class="label">Price</span> <span class="price">$40</span><span class="stock">In stock</span></li>
<li class="item"><a class="title" href="/p/4">Glass kettle</a><span class="label">Price</span> <span class="price">$33</span><span class="stock">In stock</span></li></ul>
<div id="feed" style="height:200px;overflow:auto"></div>
<script>
let n = 0; const feed = document.getElementById('feed');
function more() { for (let i = 0; i < 10 && n < 45; i++, n++) { const d = document.createElement('div'); d.className = 'row'; d.style.height = '40px'; d.innerHTML = '<b class="who">User ' + n + '</b> <i class="msg">Message ' + n + '</i>'; feed.append(d); } }
more(); feed.addEventListener('scroll', () => { if (feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 5) more(); });
</script>`,
  "/big": `<!doctype html><title>Big</title><table aria-label="Log"><tr><th>N</th><th>Square</th></tr>${Array.from({ length: 250 }, (_, i) => `<tr><td>${i}</td><td>${i * i}</td></tr>`).join("")}</table>`,
  "/print": `<!doctype html><title>Receipt</title><h1>Receipt 42</h1><p style="background:#eee">Paid $12.50</p>`,
  "/device": `<!doctype html><meta name="viewport" content="width=device-width"><title>Device</title><h1>Device</h1><button id="b" style="position:absolute;left:30px;top:120px;width:120px;height:40px" onclick="window.hit = (window.hit||0)+1">Tap me</button>
<script>window.info = () => JSON.stringify({ w: innerWidth, touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0, ua: navigator.userAgent, dark: matchMedia('(prefers-color-scheme: dark)').matches });</script>`,
};

const srv = http
  .createServer(async (req, res) => {
    res.setHeader("content-type", "text/html");
    if (req.url === "/later") await wait(1200);
    if (req.url === "/ping") { res.setHeader("content-type", "text/plain"); res.end("pong"); return; }
    res.end(pages[req.url] || "<title>Other</title><h1>Other</h1>");
  })
  .listen(0);
const site = `http://127.0.0.1:${srv.address().port}`;
const key = "test-test-test-test";
fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ port: PORT, key }));
const host = spawn(process.execPath, [path.join(root, "host", "cli.js"), "serve"], { env, stdio: "ignore" });
for (let i = 0; i < 40; i++) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break;
  await wait(150);
}
const ext = path.join(root, "dist", "chrome");
const ctx = await chromium.launchPersistentContext(path.join(home, "profile"), {
  channel: "chromium",
  headless: true,
  viewport: null,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1100,800"],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker");
await sw.evaluate(async ({ key, port, trusted }) => { await chrome.storage.local.set({ key, port, trusted }); await refreshStandby(); }, { key, port: PORT, trusted: TRUSTED });
const tab = await ctx.newPage();
// Playwright answers dialogs itself unless the page has a listener; this one
// leaves them for Tether and records what it saw.
const seen = [];
tab.on("dialog", (d) => seen.push(`${d.type()}:${d.message()}`));
await tab.goto(site);
const client = new Client({ name: "claude-code", version: "test" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "host", "cli.js")], env, stderr: "inherit" }));
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const out = { text: r.content.map((c) => c.text ?? `[${c.type}]`).join("\n"), r };
  globalThis.lastOut = `${name}: ${out.text}`;
  return out;
};
const ev = (code) => tab.evaluate(code);
const refIn = (snap, label) => snap.match(new RegExp(`${label.replace(/[()[\]]/g, "\\$&")}[^\\n]*?\\[(e\\d+)\\]`))?.[1];

try {
  const tabId = await sw.evaluate(async (url) => {
    const [t] = await chrome.tabs.query({ url: url + "/*" });
    await share(t.id);
    return t.id;
  }, site);
  await wait(1200);

  // ---- reads across a navigation
  {
    await ev("setTimeout(() => { location.href = '/later'; }, 300)");
    const t = await call("wait_for", { text: "Arrived", timeout: 8000 });
    ok(!t.r.isError && /Found “Arrived” \(after the page changed to .*\/later\)/.test(t.text), "wait_for keeps waiting through a navigation");
    await tab.goto(site);
    await ev("setTimeout(() => { location.href = '/later'; }, 100)");
    await wait(400);
    const s = await call("snapshot");
    ok(!s.r.isError && /Arrived|Start/.test(s.text), "snapshot during a navigation reads a page instead of failing");
    await tab.goto(site);
    await ev("setTimeout(() => { location.href = '/later'; }, 200)");
    const g = await call("wait_for", { text: "Never here", timeout: 2500 });
    ok(g.r.isError && /Timed out after 2500ms/.test(g.text) && !/message channel/.test(g.text), "a wait that times out after a navigation says so plainly");
  }

  // ---- dialogs
  {
    await tab.goto(site + "/dialogs");
    await wait(300);
    let snap = (await call("snapshot")).text;
    const r = (name) => refIn(snap, `button "${name}"`);
    let t = await call("click", { ref: r("Alert") });
    ok(!t.r.isError && /alert: “Saved it”\. Tether pressed OK/.test(t.text), "an alert is closed with OK and reported");

    t = await call("click", { ref: r("Check") });
    if (TRUSTED) {
      ok(/“Keep going\?”[\s\S]*answer_dialog/.test(t.text), "a confirm stays open for the agent and the result says how to answer");
      const blocked = await call("snapshot");
      ok(blocked.r.isError && /confirm box: “Keep going\?”/.test(blocked.text), "while it is open, other calls say a dialog is open instead of hanging");
      t = await call("answer_dialog", { accept: true });
      ok(!t.r.isError && (await ev("window.c")) === true, "answer_dialog accepts it");
    } else {
      ok(/“Keep going\?”[\s\S]*answered Cancel[\s\S]*dialog: "accept"/.test(t.text) && (await ev("window.c")) === false, "without the debugger a confirm gets Cancel and the result says how to accept");
      t = await call("click", { ref: r("Check"), dialog: "accept" });
      ok(/answered OK/.test(t.text) && (await ev("window.c")) === true, "dialog: accept answers OK");
    }

    t = await call("click", { ref: r("Prompt"), dialog: "accept", dialog_text: "Uday" });
    ok((await ev("window.p")) === "Uday" && /OK with “Uday”/.test(t.text), "a prompt gets the text the agent gave");

    // A risky confirm behind a plain button: the agent can't accept it alone.
    t = await call("click", { ref: r("Tidy"), dialog: "accept" });
    if (TRUSTED) {
      ok(/Delete all drafts/.test(t.text) && /answer_dialog/.test(t.text), "a risky confirm isn't accepted on the agent's say so");
      t = await call("answer_dialog", { accept: true });
      ok(t.r.isError && /the user answers it/.test(t.text), "answer_dialog won't accept a risky confirm either");
      await call("answer_dialog", { accept: false });
    } else {
      ok(/Delete all drafts[\s\S]*answered Cancel[\s\S]*user/.test(t.text), "a risky confirm is cancelled and handed to the user");
    }
    ok((await ev("window.t")) === false, "the risky confirm was not accepted");

    // A risky button: the user allows the click, which covers its confirm box.
    const pending = call("click", { ref: r("Remove"), dialog: "accept" });
    let c = null;
    for (let i = 0; i < 30 && !c; i++) { await wait(150); c = await sw.evaluate((id) => state.confirming.get(id) || null, tabId); }
    ok(!!c, "the Remove button asks the user first");
    await sw.evaluate((id) => answerConfirm(id, true), tabId);
    t = await pending;
    ok((await ev("window.d")) === true, "once the user allowed the click, its confirm is accepted");

    // A confirm that opens just after the click returned.
    t = await call("click", { ref: r("Later") });
    await wait(900);
    if (TRUSTED) {
      t = await call("snapshot");
      ok(t.r.isError && /Late one/.test(t.text), "a confirm opened just after the action is reported on the next call");
      await call("answer_dialog", { accept: false });
    } else {
      t = await call("scroll", { dy: 10 });
      ok(/Late one/.test(t.text) && (await ev("window.late")) === false, "a confirm opened just after the action is answered and reported with the next result");
    }

    // Leave site?
    snap = (await call("snapshot")).text;
    await call("type", { ref: refIn(snap, 'textbox "Draft"'), text: "unsaved words" });
    t = await call("navigate", { url: site + "/later" });
    ok(/unsaved changes/.test(t.text) && /leave: true/.test(t.text) && tab.url().endsWith("/dialogs"), "navigating away from unsaved work stays and says how to leave");
    t = await call("navigate", { url: site + "/later", leave: true });
    ok(!t.r.isError && /Arrived/.test(t.text), "leave: true leaves anyway");

    if (TRUSTED) {
      await tab.goto(site + "/dialogs");
      await wait(2000);
      await ev("setTimeout(() => alert('From a timer'), 50)");
      await wait(300);
      t = await call("snapshot");
      ok(t.r.isError && /alert: “From a timer”/.test(t.text), "a dialog outside any action is left open and the agent is told");
      t = await call("answer_dialog", { accept: true });
      ok(!t.r.isError && /pressed OK/.test(t.text), "answer_dialog closes it");
    }
  }

  // ---- tables and lists
  {
    await tab.goto(site + "/tables");
    await wait(300);
    let t = await call("extract_table");
    ok(/table “Invoices”: 4 rows; Number, Number link, Date, Total/.test(t.text), "a real table is listed with its caption, rows and columns");
    ok(/“People”: 2 rows; Name, Role/.test(t.text), "an ARIA grid is listed");
    const lists = t.text.split("\n").filter((l) => / list /.test(l));
    ok(lists.some((l) => /4 rows; title, title link, Price, stock/.test(l)), `a card list gets columns from its classes and its labels (${lists.join(" / ")})`);
    const tref = t.text.match(/(e\d+) table “Invoices”/)?.[1];
    t = await call("extract_table", { ref: tref, format: "json" });
    const rows = JSON.parse(t.text.slice(t.text.indexOf("[")));
    ok(rows[2]?.Date === "2026-02-03" && rows[2]["Number link"]?.endsWith("/inv/3") && rows[3]?.Number === "Sum" && rows[3]?.Date === "" && rows[3]?.Total === "$60.00", "rowspan repeats the value, colspan doesn't, links get their own column");
    const lref = lists.find((l) => /title/.test(l))?.match(/(e\d+)/)?.[1];
    t = await call("extract_table", { ref: lref });
    ok(/\| Red kettle \| http[^|]*\/p\/2 \| \$27 \| Sold out \|/.test(t.text), "a list comes back as a Markdown table");
    const fref = lists.find((l) => /10 rows/.test(l))?.match(/(e\d+)/)?.[1];
    t = await call("extract_table", { ref: fref, scroll_to_end: true, format: "csv" });
    ok(/45 rows, after scrolling to the end/.test(t.text) && /User 44,Message 44/.test(t.text), "scroll_to_end loads a list that grows as it scrolls");
    await tab.goto(site + "/big");
    await wait(200);
    t = await call("extract_table");
    t = await call("extract_table", { ref: t.text.match(/(e\d+) table/)?.[1] });
    const file = t.text.match(/^(.*\.csv)$/m)?.[1];
    ok(file && fs.existsSync(file) && fs.readFileSync(file, "utf8").split("\r\n").length === 252, "a big table is written to a CSV file");
  }

  // ---- emulate
  {
    await tab.goto(site + "/device");
    await wait(300);
    const info = async () => JSON.parse(await ev("info()"));
    let t = await call("emulate", { device: "iPhone 15" });
    if (!TRUSTED) {
      ok(t.r.isError && /Real input/.test(t.text), "emulate needs the debugger and says so");
    } else {
      ok(/Emulating iPhone 15 \(393x852, touch\)/.test(t.text) && /Reload/.test(t.text), "emulate reports what it set and asks for a reload");
      await call("navigate", { action: "reload" });
      let i = await info();
      ok(i.w === 393 && i.touch && /iPhone/.test(i.ua), `the page sees a phone (${i.w}px, touch ${i.touch})`);
      const shot = await call("screenshot", { max_side: 1280 });
      const img = shot.r.content.find((c) => c.type === "image");
      ok(img && shot.r.content.length, "screenshots work while emulating");
      const w = Number(shot.text.match(/(\d+)x\d+ px/)?.[1] || 393);
      t = await call("click_at", { x: Math.round((90 * w) / 393), y: Math.round((140 * w) / 393) });
      ok((await ev("window.hit")) === 1, "click_at hits the right element at the emulated size");
      t = await call("emulate", { network: "offline", dark: true });
      i = await info();
      const offline = await ev("fetch('/ping').then(() => 'ok', () => 'failed')");
      ok(offline === "failed" && i.dark && /offline, dark mode/.test(t.text), "offline makes fetches fail; dark mode is on");
      await call("emulate", { network: { latency: 700 } });
      const ms = await ev("(async () => { const t0 = performance.now(); await fetch('/ping?' + Math.random()); return performance.now() - t0; })()");
      ok(ms >= 650, `a slow network is slower (${Math.round(ms)} ms)`);
      t = await call("emulate", { reset: true });
      await call("navigate", { action: "reload" });
      i = await info();
      ok(i.w > 900 && !/iPhone/.test(i.ua) && !i.dark, "reset puts everything back");
    }
  }

  // ---- tab groups
  {
    const groupOf = (url) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u))?.groupId ?? null, url);
    const opened = [];
    for (const q of ["one", "two"]) opened.push((await call("open_tab", { url: `${site}/?${q}` })).text.match(/Opened (\S+)/)?.[1]);
    const g1 = await groupOf(site + "/?one"), g2 = await groupOf(site + "/?two");
    ok(g1 != null && g1 !== -1 && g1 === g2, `the agent's tabs share one tab group (${g1}, ${g2})`);
    const userTab = await sw.evaluate(async (id) => (await chrome.tabs.get(id)).groupId, tabId);
    ok(userTab === -1, "the tab the user shared stays out of the group");
    for (const h of opened) if (h) await call("close_tab", { tab: h });
    await tab.bringToFront();
  }

  // ---- PDF
  {
    await tab.goto(site + "/print");
    await wait(300);
    const pdfAt = (t) => t.text.match(/^Saved (.*\.pdf)$/m)?.[1];
    let t = await call("save_pdf", { filename: "receipt" });
    let file = pdfAt(t);
    const head = file && fs.existsSync(file) ? fs.readFileSync(file).subarray(0, 5).toString() : "";
    if (TRUSTED) ok(head === "%PDF-" && /1 page, .*selectable/.test(t.text) && file.endsWith("receipt.pdf") && fs.readFileSync(file).length > 1000, "save_pdf prints the page to a real PDF in Downloads");
    else ok(head === "%PDF-" && /screenshots/.test(t.text) && /Real input/.test(t.text), "without the debugger save_pdf makes a PDF from screenshots and says why");
    t = await call("save_pdf", { as_image: true });
    file = pdfAt(t);
    ok(file && fs.readFileSync(file).subarray(0, 5).toString() === "%PDF-" && /Receipt/.test(path.basename(file)) && /isn't selectable/.test(t.text), "as_image makes a PDF from screenshots, named after the page");
  }
} catch (e) {
  console.error("FAIL: threw", e);
  process.exitCode = 1;
} finally {
  await client.close().catch(() => {});
  await ctx.close().catch(() => {});
  srv.close();
  host.kill();
  console.log(process.exitCode ? "\nSOME CHECKS FAILED" : "\nall checks passed");
  process.exit();
}
