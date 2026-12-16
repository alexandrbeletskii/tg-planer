import { DatabaseSync } from "node:sqlite";
export const sqlite = new DatabaseSync(
  process.env.PLANNER_LOCAL_DB || ":memory:",
);
export function table(name, cols, indexes) {
  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS " +
      name +
      " (" +
      Object.values(cols)
        .map((c) => c.definition)
        .join(",") +
      ")",
  );
  for (const x of Object.values(indexes(cols))) sqlite.exec(x);
}
function column(name, type) {
  return {
    name,
    definition: name + " " + type,
    primaryKey() {
      this.definition += " PRIMARY KEY AUTOINCREMENT";
      return this;
    },
    notNull() {
      this.definition += " NOT NULL";
      return this;
    },
  };
}
export const integer = (name) => column(name, "INTEGER"),
  text = (name) => column(name, "TEXT");
export const index = (name, unique = "") => ({
  on: (c) =>
    "CREATE " +
    unique +
    " INDEX IF NOT EXISTS " +
    name +
    " ON families(" +
    c.name +
    ")",
});
export const uniqueIndex = (name) => index(name, "UNIQUE");
export const db = {
  async run(sql, p) {
    const r = sqlite.prepare(sql).run(p);
    return { rowsAffected: r.changes, lastInsertRowid: r.lastInsertRowid };
  },
  async get(sql, p) {
    return sqlite.prepare(sql).get(p);
  },
  async all(sql, p) {
    return sqlite.prepare(sql).all(p);
  },
};
export class EndpointError extends Error {}
export const sent = [];
export const api = {
  async getChatMember() {
    return { status: "creator" };
  },
  async sendMessage(msg) {
    sent.push(msg);
    return { ...msg, message_id: sent.length };
  },
  async editMessageText(msg) {
    sent.push(msg);
  },
  async answerCallbackQuery() {},
};
export const tasks = { async enqueue() {} };
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS devkv(key TEXT PRIMARY KEY,value TEXT NOT NULL,expiry INTEGER NOT NULL)",
);
function get(key) {
  const item = sqlite
    .prepare("SELECT value FROM devkv WHERE key=? AND expiry>?")
    .get(key, Date.now());
  return item ? JSON.parse(item.value) : null;
}
function set(key, value, opts = {}) {
  sqlite
    .prepare("INSERT OR REPLACE INTO devkv VALUES(?,?,?)")
    .run(key, JSON.stringify(value), Date.now() + (opts.ttl ?? 1e9) * 1000);
  return true;
}
export const kv = {
  async get(key) {
    return get(key);
  },
  async set(key, value, opts) {
    return set(key, value, opts);
  },
  async delete(key) {
    return sqlite.prepare("DELETE FROM devkv WHERE key=?").run(key).changes > 0;
  },
  async add(key, value, opts) {
    return get(key) === null && set(key, value, opts);
  },
  async incr(key, n, opts) {
    const v = (get(key) || 0) + n;
    set(key, v, opts);
    return v;
  },
};
export const fetch = () => {
  throw Error("Local adapter has no external network");
};
