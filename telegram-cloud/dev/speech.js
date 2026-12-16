import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
const remove = process.argv.includes("--remove");
let input = { remove };
if (!remove) {
  if (!process.stdin.isTTY) throw Error("Use an interactive terminal");
  const rl = createInterface({
    input: process.stdin,
    output: new Writable({
      write(chunk, enc, done) {
        done();
      },
    }),
    terminal: true,
  });
  process.stdout.write("Ключ Deepgram (скрытый ввод) → ");
  try {
    input.key = (await rl.question("")).trim();
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
  if (!/^[a-zA-Z0-9_-]{20,180}$/.test(input.key))
    throw Error("Проверьте формат ключа");
}
// The CLI prints a run header containing arguments. Do not display it.
if (input.key) {
  const output = console.log.bind(console);
  console.log = (...parts) => {
    if (parts.some((v) => String(v).includes("configureSpeech"))) return;
    output(...parts.map((v) => String(v).replaceAll(input.key, "[hidden]")));
  };
}
// Invoke the installed CLI in-process. The key is not a shell argument.
process.argv = [
  process.execPath,
  "tgcloud",
  "run",
  "tasks/configureSpeech",
  JSON.stringify(input),
];
await import("../node_modules/@tgcloud/cli/bin/tgcloud.js");
