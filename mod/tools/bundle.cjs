// bundle.cjs <out.js> [before.js]: joins texts, names, lessons and all screens into the mod's one script.
// before.js goes in front of it. Private test builds use it for ready-made answers (MOCK) and a test run (TEST).
const fs = require("fs"), path = require("path"), src = path.resolve(__dirname, "../src") + "/"; global.window = {};
for (const f of ["texts", "names", "words"]) require(src + f + ".js");
const parts = ["core", "link", "window", "review", "history", "course", "after", "main"].map((f) => fs.readFileSync(src + f + ".js", "utf8"));
const before = process.argv[3] ? fs.readFileSync(process.argv[3], "utf8") + "\n" : "";
const js = `(function () {\n"use strict";\nconst TEXT=${JSON.stringify(window.TEXT)},NAMES=${JSON.stringify({ heroes: window.NAMES.heroes })},LESSON=${JSON.stringify(window.LESSON)};\n${before}${parts.join("\n")}\n})();\n`;
new Function("$", js); // syntax check
const missing = [...new Set([...parts.join("\n").matchAll(/\bt\("(\w+)"\s*[,)]/g)].map((m) => m[1]))].filter((k) => !window.TEXT[k]);
if (missing.length) throw new Error("no text for: " + missing.join(", "));
fs.writeFileSync(process.argv[2], js); console.log(js.length, "characters");
