import { cp, rm, readFile, writeFile } from "node:fs/promises";
const out = "hosting/public/";
await rm(out, { recursive: true, force: true });
await cp("dist", out, { recursive: true });
const source = await readFile(out + "app.js", "utf8");
const start = source.indexOf("const request = async");
const end = source.indexOf("function fail(", start);
if (start < 0 || end <= start) throw Error("Unexpected client source");
const client =
  source.slice(0, start) +
  `
async function request(input,name='planner'){
 if(!tg?.initData)throw Error('Откройте личный чат с ботом и нажмите «Календарь».')
 const r=await fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Init-Data':tg.initData},body:JSON.stringify(input)})
 const data=await r.json()
 if(!r.ok)throw Error(data.message||"Откройте планер заново")
 return data
}
` +
  source.slice(end);
await writeFile(
  out + "app.js",
  client
    .replaceAll("?startapp=join_", "?start=join_")
    .replaceAll('?startapp"', '?start=calendar"'),
);
for (const file of ["ru-022.tar.gz", "vosk.js"]) {
  const bytes = await readFile(out + file);
  const step = 4 * 1024 ** 2;
  let i = 0;
  for (let n = 0; n < bytes.length; n += step)
    await writeFile(out + file + ".p" + i++, bytes.subarray(n, n + step));
  await rm(out + file);
  console.log(file, i, "parts");
}
