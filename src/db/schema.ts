import { sqliteTable, text, integer, index, primaryKey } from "drizzle-orm/sqlite-core";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  username: text("username").unique(),
  language: text("language", { enum: ["en", "es"] }).notNull().default("es"),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "user"] }).notNull().default("user"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  activityClearedAt: integer("activity_cleared_at", { mode: "timestamp" }),
  /** JSON array of dismissed activity event ids (check_result.id or degradation_alert_event.id). */
  activityDismissedIds: text("activity_dismissed_ids"),
  onboardingCompleted: integer("onboarding_completed", { mode: "boolean" }),
  onboardingStep: text("onboarding_step"),
  /** Optional headline on /status/[username]; falls back to username. */
  statusPageTitle: text("status_page_title"),
  /** Optional subtitle under the title on the public status page. */
  statusPageTagline: text("status_page_tagline"),
  /** When true, show the default product footer on the public status page. */
  statusPageShowPoweredBy: integer("status_page_show_powered_by", {
    mode: "boolean",
  }).default(true),
});

export const monitor = sqliteTable("monitor", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  clientName: text("client_name"),
  url: text("url").notNull(),
  intervalMinutes: integer("interval_minutes").notNull().default(5),
  timeoutSeconds: integer("timeout_seconds").notNull().default(15),
  method: text("method", { enum: ["GET", "HEAD", "POST", "PUT", "PATCH"] }).notNull().default("GET"),
  expectedStatusCodes: text("expected_status_codes").notNull().default("200-299"),
  requestHeaders: text("request_headers").notNull().default("[]"),
  requestBody: text("request_body"),
  requestBodyType: text("request_body_type", { enum: ["none", "text", "json", "form"] }).notNull().default("none"),
  followRedirects: integer("follow_redirects", { mode: "boolean" }).notNull().default(true),
  maxRedirects: integer("max_redirects").notNull().default(20),
  lastCheckAt: integer("last_check_at", { mode: "timestamp" }),
  currentStatus: integer("current_status", { mode: "boolean" }),
  lastStatusChangedAt: integer("last_status_changed_at", { mode: "timestamp" }),
  /** Copy of lastStatusChangedAt when user acks current down episode; cleared on recovery. */
  downtimeAckEpisodeAt: integer("downtime_ack_episode_at", { mode: "timestamp" }),
  alertEmail: integer("alert_email", { mode: "boolean" }),
  alertEmailTo: text("alert_email_to"),
  sslMonitoring: integer("ssl_monitoring", { mode: "boolean" }),
  sslValid: integer("ssl_valid", { mode: "boolean" }),
  sslExpiresAt: integer("ssl_expires_at", { mode: "timestamp" }),
  sslLastCheckedAt: integer("ssl_last_checked_at", { mode: "timestamp" }),
  showOnStatusPage: integer("show_on_status_page", { mode: "boolean" }),
  paused: integer("paused", { mode: "boolean" }),
  consecutiveFailures: integer("consecutive_failures"),
  type: text("type", { enum: ["http", "keyword", "dns", "tcp"] }).notNull().default("http"),
  keywordContains: text("keyword_contains"),
  keywordShouldExist: integer("keyword_should_exist", { mode: "boolean" }).default(true),
  dnsRecordType: text("dns_record_type"),
  dnsExpectedValue: text("dns_expected_value"),
  tcpHost: text("tcp_host"),
  tcpPort: integer("tcp_port"),
  maintenanceStartsAt: integer("maintenance_starts_at", { mode: "timestamp" }),
  maintenanceEndsAt: integer("maintenance_ends_at", { mode: "timestamp" }),
  maintenanceNote: text("maintenance_note"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  // Degradation alert feature
  degradationAlertEnabled: integer("degradation_alert_enabled", { mode: "boolean" }),
  baselineP75Ms: integer("baseline_p75_ms"),
  baselineSampleCount: integer("baseline_sample_count"),
  consecutiveDegradedChecks: integer("consecutive_degraded_checks"),
  degradingAlertSentAt: integer("degrading_alert_sent_at", { mode: "timestamp" }),
  baselineResetAt: integer("baseline_reset_at", { mode: "timestamp" }),
});

export const checkResult = sqliteTable(
  "check_result",
  {
    id: text("id").primaryKey(),
    monitorId: text("monitor_id")
      .notNull()
      .references(() => monitor.id, { onDelete: "cascade" }),
    statusCode: integer("status_code"),
    responseTimeMs: integer("response_time_ms"),
    dnsMs: integer("dns_ms"),
    connectMs: integer("connect_ms"),
    tlsMs: integer("tls_ms"),
    ttfbMs: integer("ttfb_ms"),
    attempts: integer("attempts"),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    message: text("message"),
    duringMaintenance: integer("during_maintenance", { mode: "boolean" }),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  },
  (t) => [index("check_result_monitor_created_idx").on(t.monitorId, t.createdAt)]
);

/** Logged when a degradation threshold is crossed (same moment as degradingAlertSentAt is set). */
export const degradationAlertEvent = sqliteTable("degradation_alert_event", {
  id: text("id").primaryKey(),
  monitorId: text("monitor_id")
    .notNull()
    .references(() => monitor.id, { onDelete: "cascade" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  recentAvgMs: integer("recent_avg_ms").notNull(),
  baselineP75Ms: integer("baseline_p75_ms").notNull(),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const apiKey = sqliteTable("api_key", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull().unique(),
  keyHash: text("key_hash").notNull(),
  scope: text("scope", { enum: ["status:read"] }).notNull().default("status:read"),
  corsOrigins: text("cors_origins").notNull().default("[]"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
  lastUsedIp: text("last_used_ip"),
  revokedAt: integer("revoked_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

/** Native app sign-in: one row per device session, holding the current refresh token hash. */
export const mobileSession = sqliteTable("mobile_session", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  deviceName: text("device_name"),
  refreshTokenHash: text("refresh_token_hash").notNull().unique(),
  /** Hash of the refresh token this one replaced; presenting it again means the token leaked. */
  previousRefreshTokenHash: text("previous_refresh_token_hash"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  revokedAt: integer("revoked_at", { mode: "timestamp" }),
});

/** Push notification targets (FCM registration tokens) registered by the native app. */
export const pushDevice = sqliteTable("push_device", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  sessionId: text("session_id").references(() => mobileSession.id, { onDelete: "cascade" }),
  platform: text("platform", { enum: ["android"] }).notNull().default("android"),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp" }).notNull(),
});

/** Private, opt-in monthly report delivery settings. Claims survive process restarts. */
export const monthlyReportSchedule = sqliteTable("monthly_report_schedule", {
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  clientKey: text("client_key").notNull(),
  recipient: text("recipient").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  monitorIds: text("monitor_ids").notNull(),
  revision: text("revision").notNull(),
  startMonth: text("start_month").notNull(),
  lastPeriod: text("last_period"),
  lastStatus: text("last_status", { enum: ["sending", "sent", "failed", "review"] }),
}, table => [primaryKey({ columns: [table.userId, table.clientKey] })]);

export type User = typeof user.$inferSelect;
export type NewUser = typeof user.$inferInsert;
export type Monitor = typeof monitor.$inferSelect;
export type NewMonitor = typeof monitor.$inferInsert;
export type CheckResult = typeof checkResult.$inferSelect;
export type NewCheckResult = typeof checkResult.$inferInsert;
export type DegradationAlertEvent = typeof degradationAlertEvent.$inferSelect;
export type NewDegradationAlertEvent = typeof degradationAlertEvent.$inferInsert;
export type Settings = typeof settings.$inferSelect;
export type NewSettings = typeof settings.$inferInsert;
export type ApiKey = typeof apiKey.$inferSelect;
export type NewApiKey = typeof apiKey.$inferInsert;
export type MobileSession = typeof mobileSession.$inferSelect;
export type PushDevice = typeof pushDevice.$inferSelect;
