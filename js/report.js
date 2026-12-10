/*
 * BenchStat Web — report.js
 * Builds the standalone HTML report (also used, with print CSS, for the PDF report) and reads and
 * writes .bstat project files. No DOM code: the page passes in chart images as PNG data URLs.
 */
(function (root) {
  "use strict";

  var VERSION = "1.1.0";

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  var REPORT_CSS = [
    "@page { size: letter; margin: 0.8in 0.75in; }",
    "body { font-family: 'Inter', 'Segoe UI', Arial, sans-serif; color: #2E2A3A; margin: 0; background: #FFFFFF; font-size: 11pt; line-height: 1.45; }",
    ".page { max-width: 8in; margin: 0 auto; padding: 0.6in 0.5in; }",
    "header.report { border-bottom: 2px solid #5D4E8C; padding-bottom: 10px; margin-bottom: 18px; }",
    "header.report h1 { font-size: 20pt; color: #5D4E8C; margin: 0 0 4px; }",
    "header.report p { margin: 0; color: #6B6580; font-size: 9.5pt; }",
    "h2 { font-size: 14pt; color: #5D4E8C; margin: 22px 0 8px; break-after: avoid; page-break-after: avoid; }",
    ".block { margin: 0 0 16px; break-inside: avoid; page-break-inside: avoid; }",
    ".block.long { break-inside: auto; page-break-inside: auto; }",
    ".caption { font-weight: 600; margin: 0 0 4px; font-size: 10.5pt; break-after: avoid; page-break-after: avoid; }",
    "table.apa { border-collapse: collapse; width: 100%; font-size: 9.5pt; font-variant-numeric: tabular-nums; }",
    "table.apa thead th { border-top: 1.5px solid #2E2A3A; border-bottom: 1px solid #2E2A3A; text-align: right; padding: 4px 8px; font-weight: 600; }",
    "table.apa thead th:first-child, table.apa td:first-child { text-align: left; }",
    "table.apa td { padding: 3px 8px; text-align: right; white-space: nowrap; }",
    "table.apa tbody tr:last-child td { border-bottom: 1.5px solid #2E2A3A; }",
    "table.apa tr { break-inside: avoid; page-break-inside: avoid; }",
    "thead { display: table-header-group; }",
    ".note { font-size: 9pt; color: #555; margin: 4px 0 0; font-style: italic; }",
    ".interp { background: #F4F2F8; border-left: 3px solid #5D4E8C; padding: 8px 12px; margin: 0 0 16px; break-inside: avoid; page-break-inside: avoid; }",
    ".advice { border-left: 3px solid #C9A227; background: #FBF7EA; padding: 6px 12px; margin: 0 0 14px; font-size: 10pt; break-inside: avoid; page-break-inside: avoid; }",
    "figure { margin: 0 0 18px; text-align: center; break-inside: avoid; page-break-inside: avoid; }",
    "figure img { max-width: 100%; max-height: 4.2in; }",
    "figcaption { font-size: 9.5pt; color: #555; margin-top: 4px; }",
    "footer.report { margin-top: 28px; padding-top: 8px; border-top: 1px solid #DDD8EA; font-size: 8.5pt; color: #6B6580; }",
    "@media print { .page { padding: 0; max-width: none; } a { color: inherit; } }"
  ].join("\n");

  function renderTable(b) {
    var long = b.rows.length > 14 ? " long" : "";
    var h = "<div class='block" + long + "'><p class='caption'>" + esc(b.title) + "</p><table class='apa'><thead><tr>" +
            b.headers.map(function (x) { return "<th>" + esc(x) + "</th>"; }).join("") + "</tr></thead><tbody>";
    b.rows.forEach(function (r) { h += "<tr>" + r.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>"; });
    h += "</tbody></table>" + (b.note ? "<p class='note'>Note. " + esc(b.note) + "</p>" : "") + "</div>";
    return h;
  }

  // opts: {title, sections: [{title, blocks}], settings, includeCharts, includeText, images: {key: dataURL}, generated, source}
  function buildReport(opts) {
    var title = opts.title && opts.title.trim() ? opts.title.trim() : "BenchStat Report";
    var st = opts.settings || {}, html = [];
    html.push("<!DOCTYPE html><html lang='en'><head><meta charset='utf-8'><title>" + esc(title) + "</title>" +
              "<meta name='viewport' content='width=device-width, initial-scale=1'><style>" + REPORT_CSS + "</style></head><body><div class='page'>");
    html.push("<header class='report'><h1>" + esc(title) + "</h1><p>" + esc(opts.source || "") + (opts.source ? " · " : "") +
              "α = " + esc(st.alpha) + " · " + Math.round((st.confidence || 0.95) * 100) + "% confidence · generated " +
              esc(opts.generated || new Date().toLocaleString("en-US")) + "</p></header>");
    opts.sections.forEach(function (sec) {
      html.push("<h2>" + esc(sec.title) + "</h2>");
      sec.blocks.forEach(function (b) {
        if (b.type === "table") html.push(renderTable(b));
        else if (b.type === "message") {
          if (b.kind === "interp") { if (opts.includeText !== false) html.push("<p class='interp'><b>" + esc(b.title) + ".</b> " + esc(b.text) + "</p>"); }
          else html.push("<p class='advice'><b>" + esc(b.title) + ".</b> " + esc(b.text) + "</p>");
        } else if (b.type === "chart" && opts.includeCharts !== false && opts.images && opts.images[b.key]) {
          html.push("<figure><img alt='" + esc(b.title) + "' src='" + opts.images[b.key] + "'><figcaption>" + esc(b.title) +
                    (b.data && b.data.label ? " — " + esc(b.data.label) : "") + "</figcaption></figure>");
        }
      });
    });
    html.push("<footer class='report'>Made with BenchStat Web " + VERSION + ". Statistics: Welch and paired t-tests, speedup on log run times, " +
              "Welch's ANOVA with Games-Howell, and log-log regression (see the project documentation, Section 12).</footer>");
    html.push("</div></body></html>");
    return html.join("\n");
  }

  // ------------------------------------------------------------------ .bstat project files (JSON)
  function makeProject(ds, settings, options) {
    return JSON.stringify({ app: "BenchStat Web", version: VERSION, saved: new Date().toISOString(),
                            dataset: ds.toJSON(), settings: settings, options: options }, null, 1);
  }
  function readProject(text) {
    var o = JSON.parse(text);
    if (!o || !o.dataset || !Array.isArray(o.dataset.columns)) throw new Error("This is not a BenchStat project file.");
    var D = root.BS && root.BS.data ? root.BS.data : require("./data.js");
    return { dataset: D.Dataset.fromJSON(o.dataset), settings: o.settings || {}, options: o.options || {} };
  }

  var api = { buildReport: buildReport, makeProject: makeProject, readProject: readProject, esc: esc, VERSION: VERSION, REPORT_CSS: REPORT_CSS };
  root.BS = root.BS || {};
  root.BS.report = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
