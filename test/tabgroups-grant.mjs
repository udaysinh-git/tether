// Run by hand, on Windows, not part of npm test: it opens a visible Chromium
// and answers the browser's own permission prompt through Windows UI
// Automation (the Invoke pattern on the prompt's button, in windows of this
// test browser's process only; no mouse or keyboard input is sent).
// It checks that pressing Allow on "Name groups after the agent" names the
// groups that already exist (even after the worker restarted) and new ones,
// with no reload, and that Deny changes nothing and keeps offering the link.
// Run: npm run build && node test/tabgroups-grant.mjs
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const root = path.resolve(import.meta.dirname, "..");
const ext = process.env.TETHER_TEST_EXT || path.join(root, "dist", "chrome");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tether-tg-"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok  ", m); };

const ps1 = path.join(tmp, "press.ps1");
fs.writeFileSync(ps1, `param([string]$Prof, [string]$Button)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$deadline = (Get-Date).AddSeconds(30)
$proc = $null
while (-not $proc -and (Get-Date) -lt $deadline) {
  $proc = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like "*$Prof*" -and $_.CommandLine -notlike "*--type=*" } | Select-Object -First 1
  if (-not $proc) { Start-Sleep -Milliseconds 300 }
}
if (-not $proc) { "no test browser"; exit 1 }
$byPid = New-Object System.Windows.Automation.PropertyCondition($A::ProcessIdProperty, [int]$proc.ProcessId)
$isBtn = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
$named = New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, $Button)
$cond = New-Object System.Windows.Automation.AndCondition($isBtn, $named)
while ((Get-Date) -lt $deadline) {
  foreach ($w in $A::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $byPid)) {
    $b = $w.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
    if ($b -and $b.Current.ProcessId -eq $proc.ProcessId) { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); "pressed $Button"; exit 0 }
  }
  Start-Sleep -Milliseconds 300
}
"no $Button button"; exit 2
`);
const press = (prof, button) => new Promise((resolve) => {
  const p = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1, "-Prof", prof, "-Button", button], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.on("exit", () => resolve(out.trim()));
});

const srv = http.createServer((req, res) => { res.setHeader("content-type", "text/html"); res.end("<title>Page</title><h1>Page</h1>"); }).listen(0);
const site = `http://127.0.0.1:${srv.address().port}`;

async function run(button) {
  console.log(`-- ${button}`);
  const prof = path.join(tmp, `profile-${button}`);
  const ctx = await chromium.launchPersistentContext(prof, {
    channel: "chromium", headless: false, viewport: null,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1000,700"],
  });
  try {
    let sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
    const id = new URL(sw.url()).host;
    await sw.evaluate(() => chrome.storage.local.set({ key: "unused", port: 1, standby: false }));
    // An agent's group made before the grant, then a worker restart.
    const before = await sw.evaluate(async (u) => {
      const t = await chrome.tabs.create({ url: u + "/?early", active: false });
      state.shared.set(t.id, { by: "agent", since: Date.now(), agent: "claude-code" });
      await groupTab(t.id, "claude-code");
      await persist();
      return (await chrome.tabs.get(t.id)).groupId;
    }, site);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    await wait(500);
    const woke = ctx.waitForEvent("serviceworker", { timeout: 8000 }).catch(() => null);
    await page.goto(`chrome-extension://${id}/options/options.html`);
    sw = (await woke) || ctx.serviceWorkers().at(-1);
    await page.waitForSelector("#nameGroups");
    ok(await sw.evaluate(() => agentGroups.size === 0 && typeof chrome.tabGroups === "undefined"), "the worker restarted and has no tabGroups yet");

    page.click("#nameGroups").catch(() => {});
    console.log("    ", await press(prof, button));
    await wait(1500);
    const granted = await sw.evaluate(() => chrome.permissions.contains({ permissions: ["tabGroups"] }));
    const still = ctx.serviceWorkers().includes(sw) && (await sw.evaluate(() => 1).catch(() => 0)) === 1;
    ok(still, "the same worker is still running (no reload)");
    if (button === "Allow") {
      ok(granted, "the permission is granted");
      const early = await sw.evaluate((g) => chrome.tabGroups.get(g).then((x) => x.title), before);
      ok(early === "claude-code", `the group that existed before is named after its agent (${early})`);
      const later = await sw.evaluate(async (u) => {
        const t = await chrome.tabs.create({ url: u + "/?later", active: false });
        state.shared.set(t.id, { by: "agent", since: Date.now(), agent: "codex" });
        await groupTab(t.id, "codex");
        const g = await chrome.tabGroups.get((await chrome.tabs.get(t.id)).groupId);
        return `${g.title} ${g.color}`;
      }, site);
      ok(later === "codex green", `a new group gets its agent's name and colour (${later})`);
      ok(/named after it/.test(await page.textContent("#groupsNote")), "the settings say groups are named");
    } else {
      ok(!granted, "the permission is not granted");
      ok(await page.$("#nameGroups"), "the settings still offer the link");
      const g = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u + "/?early"))?.groupId, site);
      ok(g === before, "the agent's tab is still in its group");
    }
  } finally {
    await ctx.close();
  }
}

await run("Allow");
await run("Deny");
srv.close();
