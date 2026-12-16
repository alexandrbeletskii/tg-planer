import "../tgcloud/schema.js";
import { demoChat } from "./inbox.js";
import endpoint from "../tgcloud/endpoints/planner.js";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const port = Number(process.env.PORT || 8787),
  host = "127.0.0.1:" + port;
const types = {
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
};
createServer(async (req, res) => {
  const send = (code, type, body) => {
    res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(body);
  };
  if (req.headers.host !== host)
    return send(403, "text/plain", "Loopback only");
  const path = new URL(req.url, "http://" + host).pathname;
  const m = path.match(/^\/test\/([123])$/);
  if (m && req.method === "POST" && req.headers.origin === "http://" + host) {
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16000) throw Error("Too long");
      }
      const input = JSON.parse(raw);
      const user = {
        id: +m[1],
        first_name: ["", "Саша", "Лиза", "Соня"][m[1]],
      };
      const result =
        input.action === "demoChat"
          ? await demoChat(user, input)
          : await endpoint(input, {
              initData: {
                user: {
                  id: +m[1],
                  first_name: ["", "Саша", "Лиза", "Соня"][m[1]],
                },
              },
            });
      return send(200, "application/json", JSON.stringify(result));
    } catch (err) {
      return send(
        400,
        "application/json",
        JSON.stringify({ message: err.message }),
      );
    }
  }
  try {
    if (path === "/chat.html")
      return send(200, types[".html"], await readFile("./dev/chat.html"));
    if (path === "/mock.js")
      return send(200, types[".js"], await readFile("./dev/mock.js"));
    const file = path === "/" ? "/index.html" : path;
    if (!/^\/(fonts\/)?[\w.-]+$/.test(file) || !types[extname(file)])
      throw Error();
    let bytes = await readFile("./dist" + file);
    if (file === "/index.html")
      bytes = bytes
        .toString()
        .replace(
          /<script src="https:.*?<\/script>/,
          '<script src="/mock.js"></script>',
        );
    if (file === "/app.js")
      bytes = bytes
        .toString()
        .replace(/const local\s*=\s*false/, "const local=true");
    send(200, types[extname(file)], bytes);
  } catch {
    send(404, "text/plain", "Not found");
  }
}).listen(port, "127.0.0.1", () => console.log("http://" + host));
