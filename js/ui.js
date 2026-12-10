/*
 * BenchStat Web — ui.js
 * Everything on the screen: the five tabs, the editable data grid, the options panes, the live
 * result cards, the benchmark controls and the Project / Export / Settings dialogs.
 * It holds no statistical formulas: every number comes from analyses.js and stats.js.
 */
(function () {
  "use strict";
  var BS = window.BS, A = BS.analyses, D = BS.data, C = BS.charts, R = BS.runner, REP = BS.report;
  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === "class") el.className = attrs[k];
      else if (k === "text") el.textContent = attrs[k];
      else if (k === "html") el.innerHTML = attrs[k];
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k] === true ? "" : attrs[k]);
    });
    (children || []).forEach(function (c) { if (c !== null && c !== undefined) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }

  // ------------------------------------------------------------------ state
  var DEFAULT_SETTINGS = { alpha: 0.05, confidence: 0.95, decimals: 3 };
  var state = {
    ds: null, fileName: "", tab: "data", settings: Object.assign({}, DEFAULT_SETTINGS), dirty: false,
    opts: {}, selected: new Set(), bench: { running: false, handle: null, rows: [], env: null, ds: null, done: false }
  };
  function defaultOpts() {
    return {
      descriptives: { size: null, algorithms: null, histogram: true, boxplot: true },
      compare: { size: null, algorithms: null, paired: false, chart: "bar" },
      growth: { algorithms: null, chart: true },
      benchmark: { task: "sorting", algorithms: R.PRESETS.sorting.defaults.slice(), inputType: "random",
                   sizes: R.PRESETS.sorting.sizes.join(", "), repetitions: 30, warmups: 5, sameInput: true, seed: 42 }
    };
  }
  try {
    var saved = JSON.parse(localStorage.getItem("benchstat.settings") || "null");
    if (saved) state.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
  } catch (e) { /* storage may be unavailable */ }
  function saveSettings() { try { localStorage.setItem("benchstat.settings", JSON.stringify(state.settings)); } catch (e) { /* ignore */ } }

  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  // ------------------------------------------------------------------ dataset changes
  function setDataset(ds, name, keepOpts) {
    state.ds = ds; state.fileName = name || ""; state.selected = new Set(); state.dirty = false;
    var bench = state.opts.benchmark;
    if (!keepOpts) { state.opts = defaultOpts(); if (bench) state.opts.benchmark = bench; }
    ds.validate();
    renderGrid(true); renderChecks(); renderStatus(); renderActive();
  }
  function changed() { state.dirty = true; state.ds._bad = null; scheduleChecks(); }
  var checkTimer = null;
  function scheduleChecks() {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(function () { state.ds.validate(); renderChecks(); renderStatus(); paintBadCells(); }, 250);
  }

  // ------------------------------------------------------------------ tabs
  function setTab(tab) {
    state.tab = tab;
    $$(".tab").forEach(function (b) { b.classList.toggle("active", b.dataset.tab === tab); });
    $$(".view").forEach(function (v) { v.classList.toggle("active", v.id === "view-" + tab); });
    if (tab === "data") renderGrid(false); else renderActive();
  }
  var renderTimer = null;
  function scheduleRender() { clearTimeout(renderTimer); renderTimer = setTimeout(renderActive, 60); }
  function renderActive() {
    if (!state.ds) return;
    if (state.tab === "descriptives") renderAnalysis("descriptives");
    else if (state.tab === "compare") renderAnalysis("compare");
    else if (state.tab === "growth") renderAnalysis("growth");
    else if (state.tab === "benchmark") renderBenchmark();
  }

  // ------------------------------------------------------------------ data grid (virtual rows)
  var ROW_H = 30, CELL_W = 170, NUM_W = 54;
  var ROLE_OPTIONS = [["", "No role"], ["group", "Algorithm (group)"], ["size", "Input size"], ["trial", "Trial"], ["measure", "Run time (ms)"]];
  function roleOf(j) {
    var r = state.ds.roles;
    for (var k in r) if (r[k] === j) return k;
    return "";
  }
  function renderGrid(resetScroll) {
    var ds = state.ds, head = $("#gridHead");
    head.innerHTML = "";
    var row = h("div", { class: "g-head-row" }, [h("div", { class: "g-head-cell num" }, [h("div", { class: "colname", text: "#" })])]);
    ds.columns.forEach(function (name, j) {
      var sel = h("select", { "aria-label": "Role of column " + name, onchange: function () {
        ds.setRole(this.value, this.value ? j : null);
        if (!this.value) ROLE_OPTIONS.forEach(function (o) { if (o[0] && ds.roles[o[0]] === j) ds.roles[o[0]] = null; });
        changed(); renderGrid(false); renderActive();
      } }, ROLE_OPTIONS.map(function (o) { return h("option", { value: o[0], text: o[1] }); }));
      sel.value = roleOf(j);
      if (sel.value) sel.classList.add("role-set");
      row.appendChild(h("div", { class: "g-head-cell" }, [
        h("div", { class: "colname" }, [
          h("input", { value: name, "aria-label": "Column name", onchange: function () { ds.renameColumn(j, this.value || name); changed(); } }),
          h("button", { title: "Delete column", text: "×", onclick: function () {
            if (confirm("Delete the column “" + ds.columns[j] + "”?")) { ds.deleteColumn(j); changed(); renderGrid(false); renderActive(); }
          } })
        ]), sel]));
    });
    head.appendChild(row);
    var width = NUM_W + CELL_W * ds.columns.length;
    row.style.width = width + "px";
    $("#gridSpacer").style.height = (ds.rows.length * ROW_H) + "px";
    $("#gridSpacer").style.width = width + "px";
    if (resetScroll) $("#gridBody").scrollTop = 0;
    drawRows(true);
  }
  var drawn = { start: -1, end: -1 };
  function drawRows(force) {
    var ds = state.ds, body = $("#gridBody"), box = $("#gridRows");
    var start = Math.max(0, Math.floor(body.scrollTop / ROW_H) - 8);
    var end = Math.min(ds.rows.length, Math.ceil((body.scrollTop + body.clientHeight) / ROW_H) + 8);
    if (!force && start === drawn.start && end === drawn.end) return;
    drawn = { start: start, end: end };
    box.innerHTML = "";
    box.style.transform = "translateY(" + (start * ROW_H) + "px)";
    var frag = document.createDocumentFragment();
    for (var i = start; i < end; i++) frag.appendChild(gridRow(i));
    box.appendChild(frag);
    paintBadCells();
  }
  function gridRow(i) {
    var ds = state.ds, row = h("div", { class: "g-row" + (state.selected.has(i) ? " sel" : "") + (ds.excluded.has(i) ? " excluded" : ""), "data-row": i });
    row.appendChild(h("div", { class: "g-cell num", text: String(i + 1), title: ds.excluded.has(i) ? "Excluded from analyses" : "Click to select; Shift-click for a range",
      onclick: function (ev) { selectRow(i, ev.shiftKey); } }));
    ds.columns.forEach(function (c, j) {
      row.appendChild(h("div", { class: "g-cell", "data-col": j }, [h("input", { value: ds.rows[i][j], "data-r": i, "data-c": j,
        oninput: function () { ds.setCell(i, j, this.value); changed(); },
        onkeydown: function (ev) { if (ev.key === "Enter") { ev.preventDefault(); focusCell(i + (ev.shiftKey ? -1 : 1), j); } },
        onpaste: function (ev) { pasteInto(ev, i, j); } })]));
    });
    return row;
  }
  function paintBadCells() {
    var ds = state.ds, issues = ds.validate(), bad = {};
    issues.forEach(function (x) { if (x.row !== null) bad[x.row + ":" + x.col] = x.msg; });
    $$("#gridRows .g-cell[data-col]").forEach(function (cell) {
      var r = cell.parentNode.dataset.row, key = r + ":" + cell.dataset.col;
      cell.classList.toggle("bad", key in bad);
      cell.title = bad[key] || "";
    });
  }
  function focusCell(i, j) {
    var ds = state.ds;
    if (i < 0 || i >= ds.rows.length) return;
    var body = $("#gridBody"), top = i * ROW_H;
    if (top < body.scrollTop || top > body.scrollTop + body.clientHeight - ROW_H * 2) body.scrollTop = Math.max(0, top - body.clientHeight / 3);
    drawRows(true);
    var inp = $("#gridRows input[data-r='" + i + "'][data-c='" + j + "']");
    if (inp) { inp.focus(); inp.select(); }
  }
  function selectRow(i, range) {
    if (range && state.lastSel !== undefined) {
      var a = Math.min(state.lastSel, i), b = Math.max(state.lastSel, i);
      for (var k = a; k <= b; k++) state.selected.add(k);
    } else if (state.selected.has(i)) state.selected.delete(i); else state.selected.add(i);
    state.lastSel = i;
    $("#deleteRowsBtn").disabled = state.selected.size === 0;
    $("#deleteRowsBtn").textContent = state.selected.size ? "Delete " + state.selected.size + " selected row" + (state.selected.size === 1 ? "" : "s") : "Delete selected rows";
    drawRows(true);
  }
  // Pasting a block copied from Excel or Google Sheets fills cells from the current one,
  // adding rows as needed.
  function pasteInto(ev, i, j) {
    var text = (ev.clipboardData || window.clipboardData).getData("text");
    if (!/[\t\n]/.test(text.trim())) return;
    ev.preventDefault();
    var ds = state.ds, lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n");
    lines.forEach(function (line, di) {
      var cells = line.split("\t");
      while (ds.rows.length <= i + di) ds.addRow();
      cells.forEach(function (v, dj) { if (j + dj < ds.columns.length) ds.setCell(i + di, j + dj, v.trim()); });
    });
    changed(); renderGrid(false); toast("Pasted " + lines.length + " row" + (lines.length === 1 ? "" : "s") + ".");
  }

  function renderChecks() {
    var ds = state.ds, issues = ds.validate(), list = $("#issueList"), r = ds.roles;
    var sizes = ds.sizes(), groups = ds.groups(null);
    $("#dataSummary").innerHTML = "<b>" + A.fmtInt(ds.rows.length) + "</b> rows · <b>" + groups.length + "</b> algorithm" + (groups.length === 1 ? "" : "s") +
      (r.size !== null ? " · <b>" + sizes.length + "</b> input size" + (sizes.length === 1 ? "" : "s") : "") +
      (ds.excluded.size ? " · <b>" + ds.excluded.size + "</b> excluded" : "") +
      "<br>Roles: " + D.ROLES.map(function (k) { return D.ROLE_LABELS[k] + " = " + (r[k] === null ? "<i>not set</i>" : "<b>" + REP.esc(ds.columns[r[k]]) + "</b>"); }).join("; ");
    list.innerHTML = "";
    if (!issues.length) { list.appendChild(h("div", { class: "ok", html: "✓ No problems found. The data is ready to analyse." })); return; }
    issues.slice(0, 200).forEach(function (x) {
      if (x.row === null) list.appendChild(h("div", { class: "issue group", html: "<b>Check:</b> " + REP.esc(x.msg) }));
      else list.appendChild(h("button", { class: "issue", html: "<b>Row " + (x.row + 1) + ", " + REP.esc(ds.columns[x.col]) + ":</b> " + REP.esc(x.msg),
        onclick: function () { focusCell(x.row, x.col); } }));
    });
    if (issues.length > 200) list.appendChild(h("div", { class: "small", text: "… and " + (issues.length - 200) + " more." }));
  }
  function renderStatus() {
    var ds = state.ds, issues = ds.validate().length, st = state.settings;
    $("#statusData").textContent = (state.fileName ? state.fileName + " · " : "") + A.fmtInt(ds.rows.length) + " rows" + (state.dirty ? " · unsaved changes" : "");
    $("#statusIssues").innerHTML = issues ? "<span class='bad'>" + issues + " data problem" + (issues === 1 ? "" : "s") + "</span>" : "<span class='good'>Data OK</span>";
    $("#statusSettings").textContent = "α = " + st.alpha + " · " + Math.round(st.confidence * 100) + "% confidence · " + st.decimals + " decimal places";
  }

  // ------------------------------------------------------------------ options panes
  function group(title, children) { return h("div", { class: "opt-group" }, [h("h4", { text: title })].concat(children)); }
  function sizeSelect(key, allowAll) {
    var ds = state.ds, sizes = ds.sizes(), o = state.opts[key];
    if (sizes.length === 1 && sizes[0] === null) return h("div", { class: "small", text: "No input size column: every run is used." });
    var sel = h("select", { onchange: function () { o.size = this.value === "all" ? "all" : +this.value; o.algorithms = null; buildOptions(key); scheduleRender(); } },
      sizes.map(function (s) { return h("option", { value: s, text: "n = " + A.fmtInt(s) }); }));
    if (allowAll && sizes.length > 1) sel.appendChild(h("option", { value: "all", text: "All input sizes combined (descriptive only)" }));
    if (o.size === null || (o.size !== "all" && sizes.indexOf(o.size) < 0)) o.size = sizes[sizes.length - 1];
    sel.value = String(o.size);
    return sel;
  }
  function algoChecklist(key, size, tags) {
    var ds = state.ds, o = state.opts[key], all = ds.groups(size === "all" ? null : size);
    if (!o.algorithms) o.algorithms = all.slice();
    o.algorithms = o.algorithms.filter(function (a) { return all.indexOf(a) >= 0; });
    var wrap = h("div");
    all.forEach(function (a) {
      var on = o.algorithms.indexOf(a) >= 0, tag = tags ? tags(a) : null;
      wrap.appendChild(h("label", { class: "opt-row" }, [h("input", { type: "checkbox", checked: on, onchange: function () {
        if (this.checked) o.algorithms.push(a); else o.algorithms = o.algorithms.filter(function (x) { return x !== a; });
        o.algorithms.sort(function (x, y) { return all.indexOf(x) - all.indexOf(y); });
        buildOptions(key); scheduleRender();
      } }), h("span", { text: a }), tag ? h("span", { class: "tag", text: tag }) : null]));
    });
    wrap.appendChild(h("div", { class: "mini-links" }, [
      h("a", { text: "Select all", onclick: function () { o.algorithms = all.slice(); buildOptions(key); scheduleRender(); } }),
      h("a", { text: "Clear", onclick: function () { o.algorithms = []; buildOptions(key); scheduleRender(); } })]));
    return wrap;
  }
  function toggle(label, obj, prop, after) {
    return h("label", { class: "opt-row" }, [h("input", { type: "checkbox", checked: !!obj[prop], onchange: function () {
      obj[prop] = this.checked; if (after) after(); scheduleRender(); } }), h("span", { text: label })]);
  }
  function radio(name, label, obj, prop, value, after) {
    return h("label", { class: "opt-row" }, [h("input", { type: "radio", name: name, checked: obj[prop] === value, onchange: function () {
      obj[prop] = value; if (after) after(); scheduleRender(); } }), h("span", { text: label })]);
  }
  function buildOptions(key) {
    var pane = $("#opts-" + key), o = state.opts[key], ds = state.ds;
    pane.innerHTML = "";
    if (key === "descriptives") {
      pane.appendChild(group("Input size", [sizeSelect("descriptives", true)]));
      pane.appendChild(group("Algorithms", [algoChecklist("descriptives", o.size)]));
      pane.appendChild(group("Outliers (1.5 × IQR)", [
        h("button", { class: "btn block", text: "Exclude flagged runs", onclick: excludeFlagged }), h("div", { style: "height:6px" }),
        h("button", { class: "btn block ghost", text: "Include all rows", onclick: includeAll, disabled: ds.excluded.size === 0 }),
        h("div", { class: "small", style: "margin-top:6px", text: ds.excluded.size ? ds.excluded.size + " row" + (ds.excluded.size === 1 ? " is" : "s are") + " excluded from every analysis." : "No rows are excluded." })]));
      pane.appendChild(group("Plots", [toggle("Histogram", o, "histogram"), toggle("Box plot", o, "boxplot")]));
    } else if (key === "compare") {
      pane.appendChild(group("Input size", [sizeSelect("compare", false)]));
      var tags = function (a) {
        if (o.algorithms.length !== 2) return null;
        return o.algorithms[0] === a ? "A (baseline)" : o.algorithms[1] === a ? "B" : null;
      };
      pane.appendChild(group("Algorithms", [algoChecklist("compare", o.size, tags)]));
      var n = o.algorithms.length;
      pane.appendChild(group("Test", [h("div", { class: "route", html: n < 2 ? "Tick <b>two</b> algorithms for a t-test, or <b>three or more</b> for Welch's ANOVA."
        : n === 2 ? "<b>2 algorithms:</b> " + (o.paired ? "paired t-test (runs matched by input size and trial)" : "Welch's t-test (independent runs)") + ", with the speedup and its confidence interval."
        : "<b>" + n + " algorithms:</b> Welch's one-way ANOVA with the Games-Howell post-hoc test." })]));
      if (n === 2) pane.appendChild(group("Runs", [toggle("Paired runs (same input in each trial)", o, "paired", function () { buildOptions("compare"); })]));
      if (n >= 3) pane.appendChild(group("Chart", [radio("cmpChart", "Bar chart with confidence intervals", o, "chart", "bar"), radio("cmpChart", "Box plot", o, "chart", "box")]));
    } else if (key === "growth") {
      if (ds.roles.size === null) { pane.appendChild(h("div", { class: "small", text: "Set an input size column in the Data tab to use Growth." })); return; }
      pane.appendChild(group("Algorithms", [algoChecklist("growth", null)]));
      pane.appendChild(group("Plot", [toggle("Log-log plot with fitted power curves", o, "chart")]));
      pane.appendChild(group("About", [h("div", { class: "route", html: "Fits <b>ln T = ln a + k ln n</b> to every timed run. The slope <b>k</b> is the growth exponent: about 1 for linear growth, about 2 when time quadruples as n doubles." })]));
    }
  }

  // ------------------------------------------------------------------ results
  function excludeFlagged() {
    var blocks = A.descriptives(state.ds, state.opts.descriptives, state.settings), n = 0;
    blocks.forEach(function (b) { if (b.outlierTable) b.flagged.forEach(function (i) { if (!state.ds.excluded.has(i)) { state.ds.excluded.add(i); n++; } }); });
    changed(); state.ds.validate();
    toast(n ? "Excluded " + n + " flagged run" + (n === 1 ? "" : "s") + ". Paired tests also leave out their partners." : "No flagged runs to exclude.");
    buildOptions("descriptives"); renderActive(); renderChecks(); renderStatus();
  }
  function includeAll() {
    var n = state.ds.excluded.size; state.ds.excluded = new Set(); changed(); state.ds.validate();
    toast(n ? "All " + n + " excluded rows are included again." : "No rows were excluded.");
    buildOptions("descriptives"); renderActive(); renderChecks(); renderStatus();
  }

  function tableTSV(b) { return [b.headers.join("\t")].concat(b.rows.map(function (r) { return r.join("\t"); })).join("\n"); }
  function copyText(text) {
    var done = function () { toast("Copied to the clipboard."); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
    function fallback() {
      var ta = h("textarea", { style: "position:fixed;left:-9999px" }); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { toast("Copy failed; select the text instead."); }
      ta.remove();
    }
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "benchstat"; }

  function blockCard(b, ctx) {
    if (b.type === "table") {
      var t = h("table", { class: "apa" }, [h("thead", null, [h("tr", null, b.headers.map(function (x) { return h("th", { text: x }); }))]),
        h("tbody", null, b.rows.map(function (r) { return h("tr", null, r.map(function (c) { return h("td", { text: c }); })); }))]);
      var card = h("div", { class: "card" }, [h("div", { class: "card-head" }, [h("h3", { text: b.title }),
        h("span", { class: "links" }, [h("a", { text: "Copy", title: "Copy the table (paste into Excel, Sheets or Word)", onclick: function () { copyText(b.title + "\n" + tableTSV(b) + (b.note ? "\nNote. " + b.note : "")); } })])]),
        h("div", { class: "table-scroll" }, [t]), b.note ? h("p", { class: "note", text: "Note. " + b.note }) : null]);
      if (b.outlierTable && b.flagged.length) card.appendChild(h("div", { class: "card-actions" }, [
        h("button", { class: "btn", text: "Exclude flagged", onclick: excludeFlagged }),
        h("button", { class: "btn ghost", text: "Include all rows", onclick: includeAll, disabled: state.ds.excluded.size === 0 })]));
      else if (b.outlierTable && state.ds.excluded.size) card.appendChild(h("div", { class: "card-actions" }, [h("button", { class: "btn ghost", text: "Include all rows", onclick: includeAll })]));
      return card;
    }
    if (b.type === "message") {
      var badge = null;
      if (b.kind === "interp" && ctx && ctx.p !== undefined) badge = h("span", { class: "badge " + (ctx.p < state.settings.alpha ? "p-sig" : "p-ns"), text: ctx.p < state.settings.alpha ? "Significant" : "Not significant" });
      if (b.kind === "advice") badge = h("span", { class: "badge adv", text: "Advice" });
      if (b.kind === "warn") badge = h("span", { class: "badge warn", text: "Note" });
      return h("div", { class: "card " + b.kind }, [h("div", { class: "card-head" }, [h("h3", null, [badge, b.title]),
        h("span", { class: "links" }, [h("a", { text: "Copy", onclick: function () { copyText(b.text); } })])]), h("p", { text: b.text })]);
    }
    if (b.type === "chart") {
      var fig = C.figure(b), div = h("div", { class: "chart" });
      var c = h("div", { class: "card" }, [h("div", { class: "card-head" }, [h("h3", { text: b.title + (fig && fig.log ? " (log scale)" : "") }),
        h("span", { class: "links" }, [h("a", { text: "PNG", title: "Download this chart as a PNG image", onclick: function () {
          Plotly.downloadImage(div, { format: "png", filename: slug(b.title), width: div.clientWidth || 900, height: fig.layout.height || 380, scale: 2 });
        } })])]), div]);
      setTimeout(function () { if (fig) Plotly.newPlot(div, fig.data, fig.layout, { displayModeBar: false, responsive: true }); }, 0);
      return c;
    }
    return h("div");
  }
  function headerCard(title, sub) {
    return h("div", { style: "margin:0 0 14px" }, [h("h2", { style: "margin:0;font-size:20px;color:var(--accent)", text: title }), sub ? h("div", { class: "small", style: "margin-top:2px", text: sub }) : null]);
  }
  function analysisBlocks(key) {
    var ds = state.ds, o = state.opts[key], st = state.settings;
    if (key === "descriptives") return A.descriptives(ds, o, st);
    if (key === "compare") return A.compare(ds, o, st);
    return A.growth(ds, o, st);
  }
  function renderAnalysis(key) {
    var ds = state.ds, res = $("#res-" + key);
    buildOptions(key);
    $$(".chart", res).forEach(function (el) { try { Plotly.purge(el); } catch (e) { /* ignore */ } });
    res.innerHTML = "";
    var inner = h("div", { class: "results-inner" });
    res.appendChild(inner);
    if (!ds.rows.length || ds.roles.measure === null || ds.roles.group === null) {
      inner.appendChild(h("div", { class: "empty" }, [h("h3", { text: "No data to analyse yet" }), h("p", { text: "Open a CSV file, load a sample, or run a benchmark in the Data tab, and set the column roles." })]));
      return;
    }
    var t0 = performance.now(), blocks;
    try { blocks = analysisBlocks(key); }
    catch (e) { blocks = [{ type: "message", kind: "warn", title: "Could not run this analysis", text: e.message }]; }
    var o = state.opts[key], titles = { descriptives: "Descriptives", compare: "Compare", growth: "Growth" };
    var sub = key === "growth" ? "Log-log regression on every timed run" :
      (o.size === "all" ? "All input sizes combined" : (o.size !== null && o.size !== undefined ? "Input size n = " + A.fmtInt(o.size) : "All runs")) +
      " · " + (o.algorithms ? o.algorithms.length : 0) + " algorithm" + (o.algorithms && o.algorithms.length === 1 ? "" : "s");
    inner.appendChild(headerCard(titles[key], sub));
    var ctx = {};
    if (key === "compare") {
      blocks.forEach(function (b) { if (b.type === "table" && /t-Test|ANOVA/.test(b.title)) ctx.p = parseP(b.rows[0][b.headers.indexOf("p")]); });
    }
    blocks.forEach(function (b) { inner.appendChild(blockCard(b, ctx)); });
    state.lastRenderMs = performance.now() - t0;
  }
  function parseP(s) { return /</.test(s) ? 0.0001 : parseFloat(String(s).replace(/^\./, "0.")); }

  // ------------------------------------------------------------------ benchmark tab
  function renderBenchmark() {
    var pane = $("#opts-benchmark"), o = state.opts.benchmark, b = state.bench;
    pane.innerHTML = "";
    var running = b.running;
    pane.appendChild(group("Task", [h("div", { class: "seg" }, ["sorting", "searching"].map(function (t) {
      return h("button", { class: o.task === t ? "on" : "", text: t === "sorting" ? "Sorting" : "Searching", disabled: running, onclick: function () {
        o.task = t; o.algorithms = R.PRESETS[t].defaults.slice(); o.sizes = R.PRESETS[t].sizes.join(", "); renderBenchmark(); } });
    }))]));
    var setAlgs = function (list) { if (!running) { o.algorithms = list.slice(); renderBenchmark(); } };
    pane.appendChild(group("Algorithms", [h("div", { class: "chips" }, R.PRESETS[o.task].algorithms.map(function (a) {
      var on = o.algorithms.indexOf(a) >= 0, th = R.theoryFor(a, o.task === "sorting" ? o.inputType : "random");
      return h("button", { class: "chip" + (on ? " on" : ""), disabled: running, title: th.note + " (" + th.label + ")", "aria-pressed": on ? "true" : "false", onclick: function () {
        if (on) o.algorithms = o.algorithms.filter(function (x) { return x !== a; }); else o.algorithms.push(a);
        o.algorithms.sort(function (x, y) { return R.PRESETS[o.task].algorithms.indexOf(x) - R.PRESETS[o.task].algorithms.indexOf(y); });
        renderBenchmark(); } }, [h("span", { text: a }), h("small", { text: th.label })]);
    })), h("div", { class: "mini-links" }, [
      h("a", { text: "Select all", onclick: function () { setAlgs(R.PRESETS[o.task].algorithms); } }),
      h("a", { text: "Defaults", onclick: function () { setAlgs(R.PRESETS[o.task].defaults); } }),
      h("a", { text: "Clear", onclick: function () { setAlgs([]); } })])]));
    pane.appendChild(group("Input type", [h("div", { class: "seg" }, [["random", "Random"], ["sorted", "Sorted"], ["reversed", "Reversed"]].map(function (p) {
      return h("button", { class: o.inputType === p[0] && o.task === "sorting" ? "on" : "", text: p[1], disabled: running || o.task === "searching",
        onclick: function () { o.inputType = p[0]; renderBenchmark(); } });
    })), o.task === "searching" ? h("div", { class: "small", style: "margin-top:6px", text: "Searching uses sorted arrays (most searches need them) and one random target per trial that every search looks for." }) : null]));
    var num = function (label, prop, min, max) {
      return h("label", { class: "opt-row", style: "justify-content:space-between" }, [h("span", { text: label }),
        h("input", { type: "number", min: min, max: max, value: o[prop], disabled: running, style: "width:90px", onchange: function () {
          var v = Math.round(+this.value); if (!(v >= min)) v = min; if (v > max) v = max; o[prop] = v; this.value = v; renderBenchmark(); } })]);
    };
    pane.appendChild(group("Settings", [
      h("label", { class: "small", text: "Input sizes (comma-separated)" }),
      h("input", { type: "text", value: o.sizes, disabled: running, onchange: function () { o.sizes = this.value; renderBenchmark(); } }),
      h("div", { style: "height:8px" }),
      num("Timed runs per size", "repetitions", 3, 500), num("Warm-up runs (discarded)", "warmups", 0, 100), num("Random seed", "seed", 0, 2147483647),
      toggle("Same input for every algorithm in a trial", o, "sameInput")]));
    var nRuns = parseSizes(o.sizes).length * o.algorithms.length * o.repetitions;
    var bar = h("div", { class: "progress" }, [h("div", { id: "runBar" })]);
    pane.appendChild(group("Run", [h("div", { class: "run-buttons" }, [
      h("button", { class: "btn primary", text: running ? "Running…" : "Run benchmark", disabled: running || o.algorithms.length < 1, onclick: startBenchmark }),
      h("button", { class: "btn danger", text: "Stop", disabled: !running, onclick: stopBenchmark })]), bar,
      h("div", { class: "run-status", id: "runStatus", "aria-live": "polite", text: b.status || (b.done ? "Finished." : "Ready: " + A.fmtInt(nRuns) + " timed runs (" +
        parseSizes(o.sizes).length + " sizes × " + o.algorithms.length + " algorithms × " + o.repetitions + " runs).") })]));
    if (b.ds && !running) pane.appendChild(group("Use the results", [
      h("button", { class: "btn primary block", text: "Replace the data in Data View", onclick: function () { useBenchmark(false); } }), h("div", { style: "height:6px" }),
      h("button", { class: "btn block", text: "Add to the data in Data View", onclick: function () { useBenchmark(true); } })]));
    pane.appendChild(h("p", { class: "small", text: "Fast runs are repeated until one measurement lasts at least " + R.DEFAULTS.minWindowMs +
      " ms, then divided. Browsers cannot pause garbage collection, and they round the timer, so timings vary more than in a compiled program." }));
    if (b.progress) $("#runBar", pane).style.width = (100 * b.progress) + "%";
    renderBenchResults();
  }
  function renderBenchResults() {
    var res = $("#res-benchmark"), b = state.bench;
    $$(".chart", res).forEach(function (el) { try { Plotly.purge(el); } catch (e) { /* ignore */ } });
    res.innerHTML = "";
    var inner = h("div", { class: "results-inner" }); res.appendChild(inner);
    inner.appendChild(headerCard("Benchmark", b.ds ? (b.done ? "Finished: " : "Running: ") + A.fmtInt(b.rows.length) + " timed runs" : "Time the preset algorithms in this browser"));
    if (!b.ds) {
      inner.appendChild(h("div", { class: "card info" }, [h("div", { class: "card-head" }, [h("h3", { text: "How the benchmark keeps timings fair" })]),
        h("p", { html: "Each algorithm first runs a few <b>warm-up</b> times (discarded) so the browser can compile it. In every trial, all algorithms get the " +
          "<b>same input</b> (and, for searching, the same target), and the order of sizes and algorithms is <b>shuffled</b> with a saved random seed, so a slow moment " +
          "in the computer does not always hit the same algorithm. Inputs are copied before the clock starts. The run happens in a <b>Web Worker</b>, so the page stays responsive and Stop works at once." })]));
      return;
    }
    var blocks = A.runnerSummary(b.ds, b.env, state.settings);
    blocks.forEach(function (blk) { inner.appendChild(blockCard(blk)); });
  }
  function parseSizes(text) {
    var out = String(text).split(/[\s,;]+/).map(function (s) { return Math.round(+s.replace(/_/g, "")); }).filter(function (n) { return n >= 2 && n <= 5000000; });
    return Array.from(new Set(out)).sort(function (a, b) { return a - b; });
  }
  function startBenchmark(cfgOverride) {
    var o = state.opts.benchmark, b = state.bench;
    var cfg = Object.assign({ task: o.task, algorithms: o.algorithms.slice(), sizes: parseSizes(o.sizes), repetitions: o.repetitions, warmups: o.warmups,
                              sameInput: o.sameInput, inputType: o.inputType, seed: o.seed }, cfgOverride && cfgOverride.sizes ? cfgOverride : {});
    if (!cfg.sizes.length) { toast("Enter at least one input size."); return; }
    if (o.task === "sorting" && Math.max.apply(null, cfg.sizes) > 20000 && cfg.algorithms.some(function (a) { var t = R.theoryFor(a, cfg.inputType); return t && t.slow; }) &&
        !confirm("Bubble, insertion and selection sort get very slow above n = 20,000. Run anyway?")) return;
    b.running = true; b.done = false; b.rows = []; b.progress = 0; b.status = "Warming up…";
    var lastDraw = 0, tStart = 0;
    document.body.classList.add("bench-running");
    b.handle = R.start(cfg, {
      onStatus: function (t) { b.status = t; var el = $("#runStatus"); if (el) el.textContent = t; },
      onRow: function (row, done, total) {
        if (!tStart) tStart = performance.now();
        b.progress = done / total;
        var left = done > 3 ? (performance.now() - tStart) / (done - 1) * (total - done) / 1000 : null;
        b.status = "Timed " + A.fmtInt(done) + " of " + A.fmtInt(total) + " runs (n = " + A.fmtInt(row.size) + ", " + row.algorithm + ")" +
          (left === null ? "" : left < 60 ? ", about " + Math.max(1, Math.round(left)) + " s left" : ", about " + Math.round(left / 60) + " min left");
        var el = $("#runBar"); if (el) el.style.width = (100 * b.progress) + "%";
        var st = $("#runStatus"); if (st) st.textContent = b.status;
        if (performance.now() - lastDraw > 700) { lastDraw = performance.now(); b.ds = R.toDataset(b.rows, b.env); b.ds.validate(); if (state.tab === "benchmark") renderBenchResults(); }
      },
      onDone: function (rows) { document.body.classList.remove("bench-running"); b.running = false; b.done = true; b.status = "Finished: " + rows.length + " timed runs."; b.ds = R.toDataset(rows, b.env); b.ds.validate(); renderBenchmark(); toast("Benchmark finished."); },
      onError: function (msg) { document.body.classList.remove("bench-running"); b.running = false; b.status = "Stopped: " + msg; renderBenchmark(); }
    });
    b.rows = b.handle.rows; b.env = b.handle.environment;
    renderBenchmark();
  }
  function stopBenchmark() {
    var b = state.bench;
    if (b.handle) b.handle.stop();
    document.body.classList.remove("bench-running");
    b.running = false; b.done = false; b.status = "Stopped after " + b.rows.length + " runs.";
    b.ds = b.rows.length ? R.toDataset(b.rows, b.env) : null;
    renderBenchmark();
  }
  function useBenchmark(append) {
    var b = state.bench, ds = state.ds;
    if (append && ds && ds.roles.group !== null && ds.roles.measure !== null) {
      var r = ds.roles;
      b.ds.rows.forEach(function (row) {
        var nr = ds.columns.map(function () { return ""; });
        nr[r.group] = row[0]; nr[r.measure] = row[3];
        if (r.size !== null) nr[r.size] = row[1];
        if (r.trial !== null) nr[r.trial] = row[2];
        ds.rows.push(nr);
      });
      ds.meta.benchmarkEnvironment = b.env; changed(); ds.validate();
      renderGrid(false); renderChecks(); renderStatus();
      toast("Added " + b.ds.rows.length + " runs to the data.");
    } else {
      var copy = D.Dataset.fromJSON(b.ds.toJSON());
      setDataset(copy, "benchmark_" + new Date().toISOString().slice(0, 10) + ".csv");
      state.dirty = true; renderStatus();
      toast("The benchmark results are now in Data View.");
    }
    setTab("data");
  }

  // ------------------------------------------------------------------ files
  function download(name, text, type) {
    var blob = text instanceof Blob ? text : new Blob([text], { type: type || "text/plain" });
    var a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function readFile(input, cb) {
    var f = input.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { cb(String(rd.result), f.name); input.value = ""; };
    rd.readAsText(f);
  }
  function confirmDiscard() { return !state.dirty || confirm("You have unsaved changes. Continue without saving?"); }
  function openCSV() { if (confirmDiscard()) $("#fileCSV").click(); }
  function saveCSV() { download((state.fileName || "benchstat_data.csv").replace(/\.\w+$/, "") + ".csv", state.ds.toCSV(), "text/csv"); state.dirty = false; renderStatus(); }
  function loadSample(name) {
    if (!confirmDiscard()) return;
    setDataset(D.sample(name), { sorting: "sample_sorting.csv", searching: "sample_searching.csv", versions: "sample_input.csv" }[name]);
    if (name === "versions") { state.opts.compare.paired = true; }
    toast("Loaded the " + D.SAMPLES[name].label.toLowerCase() + " sample.");
  }
  function saveProject() {
    var opts = JSON.parse(JSON.stringify(state.opts));
    download((state.fileName || "benchstat_project").replace(/\.\w+$/, "") + ".bstat", REP.makeProject(state.ds, state.settings, opts), "application/json");
    state.dirty = false; renderStatus(); toast("Project saved.");
  }
  function openProject() { if (confirmDiscard()) $("#fileProject").click(); }

  // ------------------------------------------------------------------ export
  function renderImage(block) {
    var fig = C.figure(block);
    if (!fig) return Promise.resolve(null);
    var w = 900, ht = fig.layout.height || 380, div = h("div", { style: "position:fixed;left:-10000px;top:0;width:" + w + "px;height:" + ht + "px" });
    document.body.appendChild(div);
    return Plotly.newPlot(div, fig.data, Object.assign({}, fig.layout, { width: w, height: ht }), { staticPlot: true })
      .then(function () { return Plotly.toImage(div, { format: "png", width: w, height: ht, scale: 2 }); })
      .then(function (url) { Plotly.purge(div); div.remove(); return url; });
  }
  function exportSections() {
    var ds = state.ds, st = state.settings, sections = [];
    if ($("#exDescriptives").checked) sections.push({ title: "Descriptives", blocks: A.descriptives(ds, state.opts.descriptives, st) });
    if ($("#exCompare").checked) sections.push({ title: "Compare", blocks: A.compare(ds, state.opts.compare, st) });
    if ($("#exGrowth").checked) sections.push({ title: "Growth", blocks: ds.roles.size !== null && ds.sizes().length >= 3 ? A.growth(ds, state.opts.growth, st) : [{ type: "message", kind: "warn", title: "Growth", text: "Growth needs runs at 3 or more input sizes." }] });
    var bds = state.bench.ds || (ds.meta && ds.meta.benchmarkEnvironment ? ds : null);
    if ($("#exBenchmark").checked && bds) sections.push({ title: "Benchmark", blocks: A.runnerSummary(bds, state.bench.env || ds.meta.benchmarkEnvironment, st) });
    var k = 0;
    sections.forEach(function (s) { s.blocks.forEach(function (b) { if (b.type === "chart") b.key = "c" + (k++); }); });
    return sections;
  }
  function buildReportHTML(withCharts) {
    var sections = exportSections(), images = {}, jobs = [];
    var charts = withCharts !== false && $("#exCharts").checked;
    if (charts) sections.forEach(function (s) { s.blocks.forEach(function (b) {
      if (b.type === "chart") jobs.push(renderImage(b).then(function (url) { images[b.key] = url; }));
    }); });
    return Promise.all(jobs).then(function () {
      return REP.buildReport({ title: $("#exTitle").value, sections: sections, settings: state.settings, includeCharts: charts,
        includeText: $("#exText").checked, images: images, source: state.fileName ? "Data: " + state.fileName : "" });
    });
  }
  function doExport() {
    var fmt = ($$("input[name=exFormat]").filter(function (r) { return r.checked; })[0] || {}).value || "print";
    var title = $("#exTitle").value.trim() || "BenchStat Report", btn = $("#doExport");
    btn.disabled = true; btn.textContent = "Preparing…";
    var finish = function () { btn.disabled = false; btn.textContent = "Export"; };
    if (fmt === "png") {
      var jobs = [];
      exportSections().forEach(function (s) { s.blocks.forEach(function (b) {
        if (b.type === "chart") jobs.push(renderImage(b).then(function (url) { if (url) download(slug(title + " " + s.title + " " + b.title) + ".png", dataURLBlob(url)); }));
      }); });
      Promise.all(jobs).then(function () { finish(); closeModals(); toast(jobs.length ? "Downloaded " + jobs.length + " chart" + (jobs.length === 1 ? "" : "s") + "." : "There are no charts to export."); }, function (e) { finish(); toast("Export failed: " + e.message); });
      return;
    }
    buildReportHTML().then(function (html) {
      if (fmt === "html") { download(slug(title) + ".html", html, "text/html"); finish(); closeModals(); toast("HTML report downloaded."); return; }
      var frame = h("iframe", { style: "position:fixed;right:0;bottom:0;width:0;height:0;border:0", title: title });
      document.body.appendChild(frame);
      frame.srcdoc = html;
      frame.onload = function () {
        finish(); closeModals();
        var prev = document.title; document.title = title;      // the PDF file name follows the title
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast("Printing is blocked here; use the HTML report instead."); }
        document.title = prev;
        setTimeout(function () { frame.remove(); }, 60000);
      };
    }, function (e) { finish(); toast("Export failed: " + e.message); });
  }
  function dataURLBlob(url) {
    var bin = atob(url.split(",")[1]), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: "image/png" });
  }

  // ------------------------------------------------------------------ dialogs and menus
  function openModal(id) { closeMenus(); if (id === "settingsModal") syncSettingsForm(); $("#" + id).hidden = false; }
  function closeModals() { $$(".modal-back").forEach(function (m) { m.hidden = true; }); }
  function closeMenus() { $$(".menu").forEach(function (m) { m.hidden = true; }); }
  function syncSettingsForm() {
    $("#setAlpha").value = state.settings.alpha.toFixed(2); $("#setConf").value = state.settings.confidence.toFixed(2); $("#setDec").value = String(state.settings.decimals);
    checkSettingsMatch();
  }
  // α and the confidence level should agree (confidence = 1 − α), or a test and its interval can disagree.
  function checkSettingsMatch() {
    var a = +$("#setAlpha").value, c = +$("#setConf").value, el = $("#settingsMismatch");
    el.hidden = Math.abs(1 - a - c) < 1e-9;
    el.textContent = "α = " + a.toFixed(2) + " goes with a " + Math.round((1 - a) * 100) + "% confidence level. With these settings, a test can call a result significant while its interval still includes zero difference.";
  }
  function applySettings() {
    state.settings = { alpha: +$("#setAlpha").value, confidence: +$("#setConf").value, decimals: +$("#setDec").value };
    checkSettingsMatch(); saveSettings(); renderStatus(); renderActive();
  }
  function act(name) {
    closeMenus();
    if (name.indexOf("sample:") === 0) return loadSample(name.slice(7));
    ({ openCSV: openCSV, saveCSV: saveCSV, openProject: openProject, saveProject: saveProject,
       reset: function () { if (confirmDiscard()) { setDataset(D.sample("sorting"), "sample_sorting.csv"); toast("Reset to the sorting sample."); } },
       goBenchmark: function () { setTab("benchmark"); },
       addRow: function () { state.ds.addRow(); changed(); renderGrid(false); focusCell(state.ds.rows.length - 1, 0); },
       addColumn: function () { var name = prompt("Name of the new column:", "column" + (state.ds.columns.length + 1)); if (name) { state.ds.addColumn(name); changed(); renderGrid(false); } },
       deleteRows: function () {
         var n = state.selected.size; if (!n || !confirm("Delete " + n + " selected row" + (n === 1 ? "" : "s") + "?")) return;
         state.ds.deleteRows(Array.from(state.selected)); state.selected = new Set(); changed(); selectRow(-1); state.selected.delete(-1);
         $("#deleteRowsBtn").disabled = true; $("#deleteRowsBtn").textContent = "Delete selected rows"; renderGrid(false); renderChecks(); renderStatus();
       } })[name]();
  }

  function init() {
    $$(".tab").forEach(function (b) { b.addEventListener("click", function () { setTab(b.dataset.tab); }); });
    $$("[data-act]").forEach(function (b) { b.addEventListener("click", function (ev) { ev.stopPropagation(); act(b.dataset.act); }); });
    $("#projectBtn").addEventListener("click", function (ev) { ev.stopPropagation(); var m = $("#projectMenu"), was = m.hidden; closeMenus(); m.hidden = !was; });
    $("#sampleBtn").addEventListener("click", function (ev) { ev.stopPropagation(); var m = $("#sampleMenu"), was = m.hidden; closeMenus(); m.hidden = !was; });
    document.addEventListener("click", closeMenus);
    $("#exportBtn").addEventListener("click", function () { $("#exBenchmark").checked = !!(state.bench.ds || (state.ds.meta && state.ds.meta.benchmarkEnvironment)); openModal("exportModal"); });
    $("#settingsBtn").addEventListener("click", function () { syncSettingsForm(); openModal("settingsModal"); });
    $$("[data-close]").forEach(function (b) { b.addEventListener("click", closeModals); });
    $$(".modal-back").forEach(function (m) { m.addEventListener("click", function (ev) { if (ev.target === m) closeModals(); }); });
    ["#setAlpha", "#setConf", "#setDec"].forEach(function (s) { $(s).addEventListener("change", applySettings); });
    $("#restoreDefaults").addEventListener("click", function () { state.settings = Object.assign({}, DEFAULT_SETTINGS); syncSettingsForm(); saveSettings(); renderStatus(); renderActive(); toast("Settings restored to the defaults."); });
    $("#doExport").addEventListener("click", doExport);
    $("#aboutVersion").textContent = REP.VERSION;
    $("#gridBody").addEventListener("scroll", function () { $("#gridHead").scrollLeft = this.scrollLeft; drawRows(false); });
    window.addEventListener("resize", function () { if (state.tab === "data") drawRows(true); });
    $("#fileCSV").addEventListener("change", function () {
      readFile(this, function (text, name) {
        var ds = D.Dataset.fromCSV(text);
        setDataset(ds, name); setTab("data");
        toast("Opened " + name + " (" + ({ ",": "comma", ";": "semicolon", "\t": "tab" }[ds.delimiter] || "comma") + "-separated, " + ds.rows.length + " rows).");
      });
    });
    $("#fileProject").addEventListener("change", function () {
      readFile(this, function (text, name) {
        try {
          var p = REP.readProject(text);
          state.settings = Object.assign({}, DEFAULT_SETTINGS, p.settings); saveSettings();
          state.opts = Object.assign(defaultOpts(), p.options);
          setDataset(p.dataset, name.replace(/\.bstat$/i, ".csv"), true);
          if (p.dataset.meta && p.dataset.meta.benchmarkEnvironment) { state.bench.env = p.dataset.meta.benchmarkEnvironment; }
          toast("Opened project " + name + ".");
        } catch (e) { alert("Could not open the project: " + e.message); }
      });
    });
    document.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); saveProject(); }
      if (ev.key === "Escape") { closeModals(); closeMenus(); }
    });
    window.addEventListener("beforeunload", function (ev) { if (state.dirty) { ev.preventDefault(); ev.returnValue = ""; } });

    R.detectPlatform();
    state.opts = defaultOpts();
    setDataset(D.sample("sorting"), "sample_sorting.csv");
    var q = new URLSearchParams(location.search);
    setTab(q.get("tab") || "data");
  }

  // Small API for the automated screenshot and speed checks (tools/capture.mjs)
  window.BSApp = {
    state: state, setTab: setTab, loadSample: function (n) { state.dirty = false; loadSample(n); }, renderActive: renderActive,
    setOpts: function (tab, o) { Object.assign(state.opts[tab], o); renderActive(); },
    setSettings: function (s) { state.settings = Object.assign({}, state.settings, s); renderStatus(); renderActive(); },
    startBenchmark: function (cfg) { Object.assign(state.opts.benchmark, cfg || {}); startBenchmark(); },
    useBenchmark: useBenchmark, excludeFlagged: excludeFlagged, includeAll: includeAll, openModal: openModal, closeModals: closeModals,
    buildReportHTML: buildReportHTML, focusCell: focusCell, setCell: function (i, j, v) { state.ds.setCell(i, j, v); changed(); renderGrid(false); state.ds.validate(); renderChecks(); renderStatus(); },
    loadCSVText: function (text, name) { setDataset(D.Dataset.fromCSV(text), name || "data.csv"); }
  };
  init();
})();
