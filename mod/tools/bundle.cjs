// bundle.cjs <out.js> [auto]: joins texts, hero names and the screen into the mod's script. "auto" opens the screen by itself, for tests.
const fs = require("fs"), path = require("path"), root = path.resolve(__dirname, ".."); global.window = {};
require(root + "/src/texts.js"); require(root + "/src/names.js");
const js = `const TEXT=${JSON.stringify(window.TEXT)},NAMES=${JSON.stringify({ heroes: window.NAMES.heroes })}${process.argv[3] === "auto" ? ",AUTO=1" : ""};\n` + fs.readFileSync(root + "/src/screen.js", "utf8");
new Function("$", js); fs.writeFileSync(process.argv[2], js); console.log(js.length, "bytes");
