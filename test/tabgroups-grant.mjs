// The real grant path for naming tab groups in Chromium: the settings link
// "Name groups after the agent" calls permissions.request, the browser shows
// its own prompt, and the test presses Allow, then Deny, in it.
// It checks that Allow names the groups that already exist (even after the
// worker restarted) and new ones, with no reload, and that Deny changes
// nothing and keeps offering the link.
//
// Nothing can answer that prompt in headless Chromium, so this runs a normal
// Chromium and presses the button through Windows UI Automation (the Invoke
// pattern on the prompt's button, in windows of this test browser's process
// only; no mouse or keyboard input is sent). By default the whole run happens
// on a separate Windows desktop that is never shown, so no window appears,
// flashes in the taskbar or takes focus on yours. Windows only: elsewhere it
// says it skipped.
//
// Run: npm run build && node test/tabgroups-grant.mjs
//   --visible             run on your own desktop, to watch it
//   TETHER_SKIP_GRANT=1   skip it
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

if (process.platform !== "win32") {
  console.log("skipped: the permission prompt check needs Windows UI Automation");
  process.exit(0);
}
if (process.env.TETHER_SKIP_GRANT) {
  console.log("skipped: TETHER_SKIP_GRANT is set");
  process.exit(0);
}

const root = path.resolve(import.meta.dirname, "..");
const ext = process.env.TETHER_TEST_EXT || path.join(root, "dist", "chrome");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tether-tg-"));
const visible = process.argv.includes("--visible");
const inner = !!process.env.TETHER_GRANT_INNER;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, m) => { if (!c) { console.error("FAIL:", m); process.exitCode = 1; } else console.log("ok  ", m); };

// ---------------------------------------------------------------- a desktop of its own
// Runs this same file again on a new desktop and prints what it printed.
// Processes started there (the browser, the UI Automation helper) stay there.
if (!visible && !inner) {
  const ps1 = path.join(tmp, "desktop.ps1");
  fs.writeFileSync(ps1, `Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class OtherDesktop {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle; public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags; public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr dev, IntPtr mode, int flags, uint access, IntPtr sa);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, string cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  public static int Run(string name, string cmd, string cwd, uint ms) {
    IntPtr desk = CreateDesktop(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
    if (desk == IntPtr.Zero) throw new Exception("CreateDesktop failed: " + Marshal.GetLastWin32Error());
    try {
      var si = new STARTUPINFO(); si.cb = Marshal.SizeOf(si); si.lpDesktop = name;
      PROCESS_INFORMATION pi;
      if (!CreateProcess(null, cmd, IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, cwd, ref si, out pi)) throw new Exception("CreateProcess failed: " + Marshal.GetLastWin32Error());
      uint code = 124;
      if (WaitForSingleObject(pi.hProcess, ms) == 0) GetExitCodeProcess(pi.hProcess, out code);
      else System.Diagnostics.Process.Start("taskkill", "/T /F /PID " + pi.dwProcessId).WaitForExit();
      CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
      return (int)code;
    } finally { CloseDesktop(desk); }
  }
}
"@
exit [OtherDesktop]::Run("tether-test-" + $PID, $env:TETHER_GRANT_CMD, $env:TETHER_GRANT_CWD, 300000)
`);
  const log = path.join(tmp, "run.log");
  const code = await new Promise((resolve) => {
    const p = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps1], {
      stdio: ["ignore", "inherit", "inherit"],
      env: { ...process.env, TETHER_GRANT_INNER: "1", TETHER_GRANT_CWD: root, TETHER_GRANT_CMD: `cmd.exe /d /c ""${process.execPath}" "${import.meta.filename}" > "${log}" 2>&1"` },
    });
    p.on("exit", resolve);
  });
  if (fs.existsSync(log)) process.stdout.write(fs.readFileSync(log, "utf8"));
  if (code === 124) console.error("FAIL: the run on its own desktop took more than 5 minutes and was stopped");
  else if (code && !fs.existsSync(log)) console.error(`FAIL: could not run on a desktop of its own (exit ${code})`);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  process.exit(code ? 1 : 0);
}

// ---------------------------------------------------------------- the browser's prompt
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
    # The prompt keeps its buttons disabled for a moment after it opens.
    if ($b -and $b.Current.ProcessId -eq $proc.ProcessId -and $b.Current.IsEnabled) {
      try { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { "could not press $Button"; exit 3 }
      "pressed $Button"; exit 0
    }
  }
  Start-Sleep -Milliseconds 200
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
    // On its own desktop the window is never seen; off the screen as well, in
    // case that desktop could not be made.
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--window-size=1000,700", ...(visible ? [] : ["--window-position=-32000,-32000"])],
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
    const page = ctx.pages()[0] || (await ctx.newPage());
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("ServiceWorker.enable");
    await cdp.send("ServiceWorker.stopAllWorkers");
    await wait(500);
    const woke = ctx.waitForEvent("serviceworker", { timeout: 8000 }).catch(() => null);
    await page.goto(`chrome-extension://${id}/options/options.html`);
    sw = (await woke) || ctx.serviceWorkers().at(-1);
    await page.waitForSelector("#nameGroups");
    ok(await sw.evaluate(() => agentGroups.size === 0 && typeof chrome.tabGroups === "undefined"), "the worker restarted and has no tabGroups yet");

    // The click goes to the page through the debugger, not the mouse.
    page.click("#nameGroups").catch(() => {});
    const said = await press(prof, button);
    ok(said === `pressed ${button}`, `the browser's prompt is answered with ${button} (${said})`);
    let granted = false;
    for (let i = 0; i < 20; i++) {
      await wait(150);
      granted = await sw.evaluate(() => chrome.permissions.contains({ permissions: ["tabGroups"] }));
      if (granted === (button === "Allow")) break;
    }
    await wait(500);
    const still = ctx.serviceWorkers().includes(sw) && (await sw.evaluate(() => 1).catch(() => 0)) === 1;
    ok(still, "the same worker is still running (no reload)");
    if (button === "Allow") {
      ok(granted, "the permission is granted");
      const early = await sw.evaluate((g) => chrome.tabGroups.get(g).then((x) => `${x.title} ${x.color}`), before);
      const want = await sw.evaluate(() => `claude-code ${groupColor("claude-code")}`);
      ok(early === want, `the group that existed before is named after its agent, in its colour (${early})`);
      const later = await sw.evaluate(async (u) => {
        const t = await chrome.tabs.create({ url: u + "/?later", active: false });
        state.shared.set(t.id, { by: "agent", since: Date.now(), agent: "codex" });
        await groupTab(t.id, "codex");
        const g = await chrome.tabGroups.get((await chrome.tabs.get(t.id)).groupId);
        return `${g.title} ${g.color}`;
      }, site);
      ok(later === "codex green", `a new group gets its agent's name and colour (${later})`);
      await page.waitForFunction(() => /named after it/.test(document.getElementById("groupsNote").textContent), null, { timeout: 5000 }).catch(() => {});
      ok(/named after it/.test(await page.textContent("#groupsNote")), "the settings say groups are named");
    } else {
      ok(!granted, "the permission is not granted");
      await wait(300);
      ok(await page.$("#nameGroups"), "the settings still offer the link");
      const g = await sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url.startsWith(u + "/?early"))?.groupId, site);
      ok(g === before, "the agent's tab is still in its group");
    }
  } finally {
    await ctx.close();
  }
}

try {
  await run("Allow");
  await run("Deny");
} catch (e) {
  console.error("FAIL: threw", e);
  process.exitCode = 1;
} finally {
  srv.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  console.log(process.exitCode ? "\nSOME CHECKS FAILED" : "\nall checks passed");
}
