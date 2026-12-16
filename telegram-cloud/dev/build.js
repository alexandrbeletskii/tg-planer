import { cp, mkdir, copyFile, rm } from "node:fs/promises";
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
await cp("client", "dist", { recursive: true });
await copyFile("tgcloud/lib/time.js", "dist/time.js");
await copyFile("node_modules/vosk-browser/dist/vosk.js", "dist/vosk.js");
await copyFile("assets/ru-022.tar.gz", "dist/ru-022.tar.gz");
await copyFile("tgcloud/lib/responsibility.js", "dist/responsibility.js");
await copyFile("tgcloud/lib/weekly.js", "dist/weekly.js");
