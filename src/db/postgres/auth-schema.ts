import { boolean, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const dateTime = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const user = pgTable(
  "User",
  {
    id: text("id").primaryKey().notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("emailVerified").notNull(),
    image: text("image"),
    discordUserId: text("discordUserId").notNull(),
    createdAt: dateTime("createdAt").notNull(),
    updatedAt: dateTime("updatedAt").notNull(),
  },
  (table) => [
    uniqueIndex("User_email_key").on(table.email),
    uniqueIndex("User_discordUserId_key").on(table.discordUserId),
  ],
);

export const session = pgTable(
  "Session",
  {
    id: text("id").primaryKey().notNull(),
    token: text("token").notNull(),
    userId: text("userId")
      .notNull()
      .references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
    expiresAt: dateTime("expiresAt").notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    createdAt: dateTime("createdAt").notNull(),
    updatedAt: dateTime("updatedAt").notNull(),
  },
  (table) => [uniqueIndex("Session_token_key").on(table.token)],
);

export const account = pgTable("Account", {
  id: text("id").primaryKey().notNull(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade", onUpdate: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: dateTime("accessTokenExpiresAt"),
  refreshTokenExpiresAt: dateTime("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: dateTime("createdAt").notNull(),
  updatedAt: dateTime("updatedAt").notNull(),
});

export const verification = pgTable("Verification", {
  id: text("id").primaryKey().notNull(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: dateTime("expiresAt").notNull(),
  createdAt: dateTime("createdAt"),
  updatedAt: dateTime("updatedAt"),
});
