import { table, integer, text, index } from "sdk/db";
export const families = table(
  "families",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    rev: integer("rev").notNull(),
    users: text("users").notNull(),

    due: integer("due"),
    body: text("body").notNull(),
  },
  (t) => ({
    due: index("next_due").on(t.due),
  }),
);
