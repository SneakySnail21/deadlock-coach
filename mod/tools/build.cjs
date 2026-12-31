// build.cjs <script.js> <out.vpk>: packs the script, the style and the game's own two menu layouts with the mod added to them.
// Needs the game installed (set DEADLOCK to its citadel folder) and the .NET 10 SDK: dotnet build tools/layout -o build/layout
const v = require("./vpk.cjs"), fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const root = path.resolve(__dirname, ".."), game = v.open((process.env.DEADLOCK || "C:/Program Files (x86)/Steam/steamapps/common/Deadlock/game/citadel/") + "pak01_dir.vpk");
// Small game screens the mod adds itself to: the main menu's footer and the Esc menu.
const LAYOUTS = ["citadel_dashboard_footer_bar", "hud_escape_menu"], css = game.read("panorama/styles/citadel_dashboard_footer_bar.vcss_c"), files = {};
fs.mkdirSync(root + "/build", { recursive: true });
for (const name of LAYOUTS) {
  const file = `panorama/layout/${name}.vxml_c`, lay = game.read(file), tmp = root + "/build/" + name;
  fs.writeFileSync(tmp + ".in", lay);
  execFileSync(process.env.DOTNET || "dotnet", [root + "/build/layout/layout.dll", "hook", tmp + ".in", tmp + ".laco", "panorama/styles/deadlock_coach.vcss_c", "panorama/scripts/deadlock_coach.vjs_c"], { stdio: "inherit" });
  files[file] = v.resource(3, [["RED2", v.block(lay, "RED2")], ["DATA", v.block(lay, "DATA")], ["LaCo", fs.readFileSync(tmp + ".laco")]]);
}
// The mod's own window: an empty panel that brings the game's base styles and ours.
{
  const lay = game.read("panorama/layout/citadel_dashboard_footer_bar.vxml_c"), tmp = root + "/build/deadlock_coach";
  execFileSync(process.env.DOTNET || "dotnet", [root + "/build/layout/layout.dll", "new", root + "/build/citadel_dashboard_footer_bar.in", tmp + ".laco", "panorama/styles/citadel_base_styles.vcss_c", "panorama/styles/deadlock_coach.vcss_c"], { stdio: "inherit" });
  files["panorama/layout/deadlock_coach.vxml_c"] = v.resource(3, [["RED2", v.block(lay, "RED2")], ["DATA", v.block(lay, "DATA")], ["LaCo", fs.readFileSync(tmp + ".laco")]]);
}
files["panorama/styles/deadlock_coach.vcss_c"] = v.resource(3, [["RED2", v.block(css, "RED2")], ["DATA", v.text(fs.readFileSync(root + "/src/coach.css", "utf8"))]]);
files["panorama/scripts/deadlock_coach.vjs_c"] = v.resource(4, [["RED2", v.block(css, "RED2")], ["DATA", fs.readFileSync(process.argv[2])]]);
v.write(process.argv[3], files);
const back = v.open(process.argv[3]); for (const f of back.list) { const b = back.read(f); if (!b.equals(files[f])) throw new Error("bad round trip " + f); console.log(f, b.length); }
