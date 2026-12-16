import { AsyncLocalStorage } from "node:async_hooks";
export const scope = new AsyncLocalStorage();
export class EndpointError extends Error {}
const sql = () => scope.getStore().storage.sql;
function query(q, p = {}) {
  const args = [];
  const stmt = q.replace(/:[a-z]+/gi, (key) => {
    args.push(p[key]);
    return "?";
  });
  return sql().exec(stmt, ...args);
}
export const db = {
  async get(q, p) {
    return query(q, p).toArray()[0];
  },
  async all(q, p) {
    return query(q, p).toArray();
  },
  async run(q, p) {
    query(q, p).toArray();
    return query(
      "SELECT changes() AS rowsAffected,last_insert_rowid() AS lastInsertRowid",
    ).one();
  },
};
function get(k) {
  const row = sql()
    .exec("SELECT data FROM entries WHERE k=? AND expiry>?", k, Date.now())
    .toArray()[0];
  return row ? JSON.parse(row.data) : null;
}
function put(k, v, opts) {
  sql().exec(
    "INSERT OR REPLACE INTO entries(k,data,expiry) VALUES (?,?,?)",
    k,
    JSON.stringify(v),
    opts?.ttl ? Date.now() + 1000 * opts.ttl : Number.MAX_SAFE_INTEGER,
  );
  return true;
}
export const kv = {
  async get(k) {
    return get(k);
  },
  async set(k, v, o) {
    return put(k, v, o);
  },
  async add(k, v, o) {
    return get(k) === null && put(k, v, o);
  },
  async delete(k) {
    sql().exec("DELETE FROM entries WHERE k=?", k);
  },
  async incr(k, n, o) {
    const v = (get(k) || 0) + n;
    put(k, v, o);
    return v;
  },
};
export const fetch = (...args) => globalThis.fetch(...args);
export const tasks = {
  async enqueue() {
    scope.getStore().backlog = true;
  },
};
function adapt(payload) {
  const site = scope.getStore().site;
  const layout = payload.reply_markup?.inline_keyboard;
  if (!layout) return payload;
  return {
    ...payload,
    reply_markup: {
      inline_keyboard: layout.map((row) =>
        row.map((b) => {
          if (!b.url?.startsWith("https://t.me/FirstTimeHearingBot?startapp"))
            return b;
          const param = new URL(b.url).searchParams.get("startapp");
          return {
            text: b.text,
            web_app: {
              url:
                site +
                "/" +
                (param ? "?startapp=" + encodeURIComponent(param) : ""),
            },
          };
        }),
      ),
    },
  };
}
async function telegram(method, payload) {
  const { token } = scope.getStore();
  const res = await fetch(
    "https://api.telegram.org/bot" + token + "/" + method,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(adapt(payload)),
      signal: AbortSignal.timeout(12000),
    },
  );
  const reply = await res.json();
  if (!reply.ok)
    throw Object.assign(Error("Telegram API error"), {
      code: reply.error_code,
    });
  return reply.result;
}
export const api = {
  sendMessage: (v) => telegram("sendMessage", v),
  editMessageText: (v) => telegram("editMessageText", v),
  answerCallbackQuery: (v) => telegram("answerCallbackQuery", v),
  async getFileContent(file_id) {
    const file = await telegram("getFile", { file_id });
    if (file.file_size > 512000 || !file.file_path) throw Error("File size");
    const res = await fetch(
      "https://api.telegram.org/file/bot" +
        scope.getStore().token +
        "/" +
        file.file_path,
    );
    if (!res.ok) throw Error("Telegram file error");
    return new Uint8Array(await res.arrayBuffer());
  },
};
