// Screenshots, a real benchmark run, browser speed checks and the sample PDF report.
//
// Drives Microsoft Edge (or Google Chrome) through the Chrome DevTools Protocol, using only
// what ships with Node.js 22 or newer (no npm packages). Run from the repository folder:
//     node tools/capture.mjs            (add --headless to hide the browser window)
// Outputs: docs/screenshots/*.png, docs/sample_report.pdf (+ .html), docs/real_benchmark_run.csv,
// tests/browser_speed.txt, tests/browser_tests.txt and docs/capture_log.txt.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = path.join(ROOT, "docs", "screenshots");
const LOG = [];
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));

function log(msg) {
  const line = new Date().toTimeString().slice(0, 8) + " " + msg;
  console.log(line);
  LOG.push(line);
  fs.writeFileSync(path.join(ROOT, "docs", "capture_log.txt"), LOG.join("\n") + "\n", "utf8");
}

const fileUrl = (p) => pathToFileURL(path.resolve(p)).href;

function findBrowser() {
  const bases = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const names = ["Microsoft\\Edge\\Application\\msedge.exe", "Google\\Chrome\\Application\\chrome.exe"];
  for (const n of names) for (const b of bases) { const p = path.join(b, n); if (fs.existsSync(p)) return p; }
  for (const p of ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                   "/usr/bin/microsoft-edge", "/usr/bin/google-chrome", "/usr/bin/chromium"]) {
    if (fs.existsSync(p)) return p;
  }
  console.error("Microsoft Edge or Google Chrome was not found.");
  process.exit(1);
}

// A minimal DevTools Protocol client over Node's built-in WebSocket.
class CDP {
  static open(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.onopen = () => resolve(new CDP(ws));
      ws.onerror = () => reject(new Error("WebSocket connection failed"));
    });
  }
  constructor(ws) {
    this.ws = ws; this.nextId = 0; this.pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id); clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(p.method + ": " + JSON.stringify(msg.error)));
      else p.resolve(msg.result || {});
    };
  }
  call(method, params = {}, timeout = 600) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(method + " timed out")); }, timeout * 1000);
      this.pending.set(id, { resolve, reject, method, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

class Browser {
  async start() {
    const exe = findBrowser();
    this.profile = fs.mkdtempSync(path.join(os.tmpdir(), "benchstat_capture_"));
    const port = 9300 + Math.floor(Math.random() * 400);
    const headless = process.argv.includes("--headless") || (process.platform === "linux" && !process.env.DISPLAY);
    const asRoot = process.platform === "linux" && process.getuid && process.getuid() === 0;
    const args = [...(headless ? ["--headless=new"] : []), ...(asRoot ? ["--no-sandbox"] : []), `--remote-debugging-port=${port}`, `--user-data-dir=${this.profile}`,
      "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1480,1000",
      "--window-position=40,20", "--allow-file-access-from-files", "about:blank"];
    this.proc = spawn(exe, args, { stdio: "ignore" });
    let targets = null;
    for (let i = 0; i < 100 && !targets; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const pages = list.filter((t) => t.type === "page");
        if (pages.length) targets = pages;
      } catch { /* browser still starting */ }
      if (!targets) await sleep(0.3);
    }
    if (!targets) { console.error("Could not connect to the browser."); process.exit(1); }
    this.cdp = await CDP.open(targets[0].webSocketDebuggerUrl);
    await this.cdp.call("Page.enable");
    await this.cdp.call("Runtime.enable");
    await this.cdp.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1.75, mobile: false });
    log("Browser: " + exe);
    return this;
  }

  async js(expr, wait = true) {
    const r = await this.cdp.call("Runtime.evaluate", { expression: expr, awaitPromise: wait, returnByValue: true });
    if (r.exceptionDetails) throw new Error("JavaScript error: " + JSON.stringify(r.exceptionDetails).slice(0, 500));
    return r.result ? r.result.value : undefined;
  }

  async goto(url, ready = "true") {
    await this.cdp.call("Page.navigate", { url });
    for (let i = 0; i < 200; i++) {
      await sleep(0.15);
      try { if (await this.js(`document.readyState === 'complete' && !!(${ready})`)) return; } catch { /* page still loading */ }
    }
    throw new Error("page did not load: " + url);
  }

  async shot(name, pause = 1.0, top = false) {
    await sleep(pause);
    await this.js("var t=document.getElementById('toast'); if (t) t.hidden = true;");
    if (top) {
      await this.js("document.querySelectorAll('.results').forEach(function(r){ r.scrollTop = 0; })");
      await sleep(0.3);
    }
    const { data } = await this.cdp.call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from(data, "base64"));
    log("saved " + name);
  }

  scrollTo(pane, selector, index = 0, offset = 70) {
    return this.js(`(function(){var p=document.querySelector('${pane}'), els=p.querySelectorAll('${selector}');
      var el=els[${index}]; if(!el) return; var card=el.closest('.card')||el;
      p.scrollTop = card.offsetTop - ${offset};})()`);
  }

  async close() {
    try { await this.cdp.call("Browser.close", {}, 5); } catch { this.proc.kill(); }
    await sleep(1);
    fs.rmSync(this.profile, { recursive: true, force: true });
  }
}

// Seeded random numbers (Mulberry32) with normal deviates (Box-Muller), so the speed files are the same every run.
function makeRandom(seed) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { gauss: () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform()) };
}

function speedCsv(kind) {
  const rnd = makeRandom(7);
  const rows = ["algorithm,input_size,trial,time_ms"];
  if (kind === "two") {
    for (let t = 1; t <= 5000; t++) {
      rows.push(`A,10000,${t},${(40 * (1 + 0.05 * rnd.gauss())).toFixed(4)}`);
      rows.push(`B,10000,${t},${(36 * (1 + 0.05 * rnd.gauss())).toFixed(4)}`);
    }
  } else {
    const algs = [["Bubble", 2.03, 20], ["Insertion", 1.98, 10.9], ["Merge", 1.14, 2.09], ["Quick", 1.13, 1.72]];
    for (const n of [500, 1000, 2000, 4000, 8000])
      for (let t = 1; t <= 500; t++)
        for (const [name, k, c] of algs)
          rows.push(`${name},${n},${t},${(c * (n / 500) ** k * (1 + 0.06 * rnd.gauss())).toFixed(4)}`);
  }
  return rows.join("\n") + "\n";
}

const TIMED = `(async function(action){
  var t0 = performance.now(); action();
  await new Promise(function(r){ setTimeout(r, 0); });
  await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
  return (performance.now() - t0) / 1000;
})`;

const write = (rel, text) => fs.writeFileSync(path.join(ROOT, rel), text, "utf8");

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await new Browser().start();
  const app = fileUrl(path.join(ROOT, "index.html"));
  try {
    // ---- the workbench with the built-in sorting sample (simulated data)
    await b.goto(app, "window.BSApp");
    await b.js("BSApp.setTab('data')");
    await b.shot("01_data_view", 1.5);
    await b.js("BSApp.setCell(4, 3, 'abc'); BSApp.setCell(9, 3, '12,5'); BSApp.setCell(14, 3, '')");
    await b.js("BSApp.focusCell(4, 3)");
    await b.shot("02_data_check", 1.0);
    await b.js("BSApp.loadSample('sorting')");
    await b.js("BSApp.setTab('descriptives')");
    await b.shot("03_descriptives", 1.5, true);
    await b.scrollTo("#res-descriptives", ".card.interp", 0, 60);
    await b.shot("04_descriptives_charts", 1.5);
    await b.js("BSApp.setTab('compare')");
    await b.shot("05_compare_anova", 1.5, true);
    await b.scrollTo("#res-compare", ".chart", 0, 330);
    await b.shot("06_compare_posthoc_chart", 1.5);
    await b.js("BSApp.setOpts('compare', {algorithms: ['Merge sort', 'Quick sort'], paired: true})");
    await b.shot("07_compare_two", 1.5, true);
    await b.js("BSApp.setOpts('compare', {algorithms: null, paired: false})");
    await b.js("BSApp.setTab('growth')");
    await b.shot("08_growth", 1.5, true);
    await b.scrollTo("#res-growth", ".chart", 0, 40);
    await b.shot("09_growth_chart", 1.5);
    await b.js("BSApp.openModal('exportModal')");
    await b.shot("10_export_dialog", 0.8);
    await b.js("BSApp.closeModals(); BSApp.openModal('settingsModal')");
    await b.shot("11_settings_dialog", 0.8);
    await b.js("BSApp.closeModals()");

    // ---- a real benchmark run in this browser (real timings)
    await b.js("BSApp.setTab('benchmark')");
    await b.shot("12_benchmark_ready", 1.0);
    log("benchmark started");
    await b.js("BSApp.startBenchmark({task: 'sorting', sizes: '500, 1000, 2000, 4000', repetitions: 30, warmups: 5, sameInput: true, seed: 42})");
    const t0 = Date.now();
    while (!(await b.js("BSApp.state.bench.done")) && Date.now() - t0 < 1500e3) await sleep(3);
    const n = await b.js("BSApp.state.bench.rows.length");
    log(`benchmark finished: ${n} runs in ${Math.round((Date.now() - t0) / 1000)} s`);
    await b.js("document.querySelector('#res-benchmark').scrollTop = 0");
    await b.shot("13_benchmark_results", 2.0);
    await b.scrollTo("#res-benchmark", "table", 1, 60);
    await b.shot("14_benchmark_environment", 1.5);
    write("docs/real_benchmark_run.csv", await b.js("BSApp.state.bench.ds.toCSV()"));
    write("docs/real_benchmark_environment.json", JSON.stringify(await b.js("BSApp.state.bench.env"), null, 1));
    const real = await b.js(`(function(){var A=BS.analyses, ds=BSApp.state.bench.ds, out={};
      out.anova = A.compare(ds, {size: 4000}, A.DEFAULTS).filter(function(x){return x.type!=='chart';});
      out.mq = A.compare(ds, {size: 4000, algorithms: ['Merge sort','Quick sort'], paired: true}, A.DEFAULTS).filter(function(x){return x.type!=='chart';});
      out.growth = A.growth(ds, {}, A.DEFAULTS).filter(function(x){return x.type!=='chart';});
      out.summary = A.runnerSummary(ds, BSApp.state.bench.env, A.DEFAULTS).filter(function(x){return x.type!=='chart';});
      return out;})()`);
    write("docs/real_benchmark_results.json", JSON.stringify(real, null, 1));

    // ---- the sample input walkthrough (Section 22)
    await b.js("BSApp.loadSample('versions'); BSApp.setTab('data')");
    await b.shot("15_sample_data", 1.2);
    await b.js("BSApp.setOpts('compare', {paired: true}); BSApp.setTab('compare')");
    await b.shot("16_sample_paired_t", 1.5, true);
    await b.js(`(function(){document.querySelector('#exTitle').value='BenchStat Report: sample_input.csv';
      document.querySelector('#exDescriptives').checked=true; document.querySelector('#exCompare').checked=true;
      document.querySelector('#exGrowth').checked=false; document.querySelector('#exBenchmark').checked=false;})()`);
    write("docs/sample_report.html", await b.js("BSApp.buildReportHTML()"));
    await b.goto(fileUrl(path.join(ROOT, "docs", "sample_report.html")));
    await sleep(1.0);
    const pdf = await b.cdp.call("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
    fs.writeFileSync(path.join(ROOT, "docs", "sample_report.pdf"), Buffer.from(pdf.data, "base64"));
    log("saved sample_report.pdf (same print styles as Export > Print / PDF report)");

    // ---- the statistics checks, run in this browser
    await b.goto(fileUrl(path.join(ROOT, "tests", "run_tests.html")), "window.TEST_RESULTS");
    const tr = await b.js("window.TEST_RESULTS");
    const ua = await b.js("navigator.userAgent");
    write("tests/browser_tests.txt", `tests/run_tests.html in ${ua}\n${tr.checks - tr.failed} of ${tr.checks} checks passed (${tr.values} values compared)\n`);
    log(`browser tests: ${tr.checks - tr.failed} of ${tr.checks} passed`);
    await b.shot("17_statistics_checks", 1.0);

    // ---- speed on 10,000-row files, measured in this browser
    await b.goto(app, "window.BSApp");
    const lines = [`Speed on 10,000-row files in ${ua}`, "Time from the action to the finished results, charts included.", ""];
    let ok = true;
    const timed = async (label, action, limit = 1.0) => {
      await b.js(TIMED + `(function(){${action}})`);            // warm-up
      const s = await b.js(TIMED + `(function(){${action}})`);
      lines.push(`  ${label.padEnd(62)} ${s.toFixed(3)} s  ${s < limit ? "PASS" : "FAIL"}`);
      ok = ok && s < limit;
    };
    await b.js(`BSApp.loadCSVText(${JSON.stringify(speedCsv("two"))}, 'speed_two_algorithms.csv')`);
    lines.push("1. Two algorithms x 5,000 runs (10,000 rows)");
    await timed("Descriptives (tables and charts)", "BSApp.setTab('data'); BSApp.setTab('descriptives')");
    await timed("Compare: Welch's t-test (tables and box plot)", "BSApp.setTab('data'); BSApp.setTab('compare')");
    await timed("Refresh after an option change (paired runs on)", "BSApp.setOpts('compare', {paired: true})");
    await b.js(`BSApp.loadCSVText(${JSON.stringify(speedCsv("four"))}, 'speed_four_algorithms.csv')`);
    lines.push("2. Four algorithms x 5 sizes x 500 runs (10,000 rows)");
    await timed("Descriptives at n = 8,000", "BSApp.setTab('data'); BSApp.setTab('descriptives')");
    await timed("Compare: Welch's ANOVA + Games-Howell", "BSApp.setTab('data'); BSApp.setTab('compare')");
    await timed("Refresh after an option change (box plot)", "BSApp.setOpts('compare', {chart: 'box'})");
    await timed("Growth: log-log regression on 10,000 runs", "BSApp.setTab('data'); BSApp.setTab('growth')");
    lines.push("", "Overall: " + (ok ? "ALL PASS" : "SOME CHECKS FAILED"));
    write("tests/browser_speed.txt", lines.join("\n") + "\n");
    lines.forEach(log);
    log("DONE");
  } catch (e) {
    log("ERROR: " + (e && e.stack ? e.stack : e));
    throw e;
  } finally {
    await b.close();
  }
}

main().catch(() => process.exit(1));
