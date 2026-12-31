// Downloads the public matches the tests run on, with every account id replaced. Usage: node fixtures.mjs
import fs from "node:fs";
const api = "https://api.deadlock-api.com/v1/", ids = [160588752, 162938062, 163354081, 163487775, 163528608, 163895034];
fs.mkdirSync("fixtures", { recursive: true });
for (const id of ids) {
  const { match_info } = await (await fetch(`${api}matches/${id}/metadata`)).json();
  for (const p of match_info.players) p.account_id = 1000 + p.player_slot;
  fs.writeFileSync(`fixtures/m-${id}.json`, JSON.stringify({ match_info }));
}
fs.writeFileSync("fixtures/metrics.json", await (await fetch(`${api}analytics/player-stats/metrics?hero_ids=1`)).text());
