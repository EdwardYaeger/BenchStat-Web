// Writes the built-in sample datasets to samples/*.csv (run: node tools/make_samples.js).
// The app generates the same numbers itself; the CSV copies are for tests and for users.
const fs = require("fs"), path = require("path");
const D = require("../js/data.js");
const out = path.join(__dirname, "..", "samples");
for (const [name, file] of [["sorting", "sample_sorting.csv"], ["searching", "sample_searching.csv"], ["versions", "sample_input.csv"]]) {
  fs.writeFileSync(path.join(out, file), D.sample(name).toCSV());
  console.log("wrote samples/" + file);
}
