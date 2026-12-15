// Structured JSON logs, one line per event, with the request or job correlation id.
import { AsyncLocalStorage } from "node:async_hooks";

export const correlation = new AsyncLocalStorage<{
  requestId: string;
  shop?: string;
}>();

type Level = "debug" | "info" | "warn" | "error";
const order: Record<Level, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};
const minLevel = order[(process.env.LOG_LEVEL as Level) ?? "info"] ?? 20;

function write(
  level: Level,
  event: string,
  fields: Record<string, unknown> = {},
) {
  if (order[level] < minLevel || process.env.LOG_SILENT === "1") return;
  const ctx = correlation.getStore();
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...ctx,
    ...fields,
  });
  (level === "error" ? process.stderr : process.stdout).write(line + "\n");
}

export const log = {
  debug: (event: string, fields?: Record<string, unknown>) =>
    write("debug", event, fields),
  info: (event: string, fields?: Record<string, unknown>) =>
    write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) =>
    write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) =>
    write("error", event, fields),
};
