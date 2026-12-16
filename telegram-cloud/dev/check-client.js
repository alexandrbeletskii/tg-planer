import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
const cfg = JSON.parse(await readFile("tgcloud.jsonc", "utf8"));
assert.equal(cfg.static.source, "dist");
const html = await readFile("dist/index.html", "utf8");
assert(html.includes("https://telegram.org/js/telegram-web-app.js"));
const js = await readFile("dist/app.js", "utf8");
assert(js.includes("Serverless.call"));
assert(
  !/localStorage|X-Demo-User|\/test\/|speech:deepgram|\/api\/voice/.test(js),
);
