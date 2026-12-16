import { createHmac } from "node:crypto";
import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
const url = "http://127.0.0.1:8790";
const key = createHmac("sha256", "WebAppData")
  .update("local-fixture-only")
  .digest();
const id = Date.now();
const auth = (id, age = 0) => {
  const args = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000) - age),
    query_id: "fixture",
    signature: "testing",
    user: JSON.stringify({ id, first_name: "Саша" }),
  });
  const data = [...args].map((v) => v.join("=")).join("\n");
  args.set("hash", createHmac("sha256", key).update(data).digest("hex"));
  return args.toString();
};
async function call(input, token = auth(id), expected = 200) {
  const r = await fetch(url + "/api/planner", {
    method: "POST",
    headers: { "X-Telegram-Init-Data": token },
    body: JSON.stringify(input),
  });
  const data = await r.text();
  assert.equal(r.status, expected, data.slice(0, 100));
  return JSON.parse(data);
}
await call({ action: "list" }, "", 401);
await call({ action: "list" }, auth(id, 90000), 401);
await call({ action: "list" }, auth(id) + "x", 401);
assert.equal(
  (await fetch(url + "/hook", { method: "POST", body: "{}" })).status,
  403,
);
const { family } = await call({ action: "create", offset: 600, name: "Test" });
await call({ family, action: "read" }, auth(id + 1), 400);
const token = (await call({ action: "invite", family })).code.split("_")[1];
await call({ action: "join", token, family }, auth(id + 1));
await call({ action: "join", token, family }, auth(id + 2), 400);
const v = await call({
  action: "save",
  title: "Test",
  task: "Я заберу",
  time: "16:00",
  day: "2030-04-05",
  family,
  who: 0,
});
const event = v.events[0];
const claim = await call(
  { action: "claim", family, id: event.id, version: 1 },
  auth(id + 1),
);
assert.equal(claim.events[0].owner, 2);
assert.equal((await call({ action: "read", family })).events[0].owner, 2);
console.log("Auth, invitations, persistence and claims OK");
for (const file of ["vosk.js", "ru-022.tar.gz"]) {
  const res = await fetch(url + "/" + file);
  const data = Buffer.from(await res.arrayBuffer());
  assert(
    data.equals(await readFile("dist/" + file)),
    file + " incorrect bytes " + data.length + " " + res.status,
  );
  console.log(file, data.length);
}
