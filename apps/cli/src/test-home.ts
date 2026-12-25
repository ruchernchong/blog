import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { onTestFinished } from "vitest";
import { cursorDbPath } from "./cursor.ts";
import { opencodeDbPath } from "./opencode.ts";
import type { Parsed, UsageEvent } from "./usage-event.ts";

/** Real-looking agent logs, with the damage found in real ones. */
const TESTDATA = join(import.meta.dirname, "../testdata");

/** An empty home folder, removed when the test ends. */
export function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), "agent-usage-bun-"));
  // Point the OpenCode parser at this home, not at the developer's own data.
  const { XDG_DATA_HOME } = process.env;
  delete process.env.XDG_DATA_HOME;
  onTestFinished(() => {
    if (XDG_DATA_HOME !== undefined) process.env.XDG_DATA_HOME = XDG_DATA_HOME;
    rmSync(home, { recursive: true, force: true });
  });
  return home;
}

export function writeLog(home: string, path: string, lines: unknown[]): string {
  const file = join(home, path);
  mkdirSync(dirname(file), { recursive: true });
  const text = lines.map((line) =>
    typeof line === "string" ? line : JSON.stringify(line),
  );
  writeFileSync(file, text.join("\n"));
  return file;
}

export function seedClaude(home: string): void {
  const copy = (from: string, to: string) =>
    cpSync(join(TESTDATA, "claude", from), join(home, to, from), {
      recursive: true,
    });
  copy("project-a", ".claude/projects");
  copy("project-b", ".config/claude/projects");
}

export function seedCodex(home: string): void {
  cpSync(join(TESTDATA, "codex"), join(home, ".codex"), { recursive: true });
}

export function seedGrok(home: string): void {
  cpSync(join(TESTDATA, "grok"), join(home, ".grok"), { recursive: true });
}

export function writeOpencode(
  home: string,
  messages: (string | null)[],
): string {
  const path = opencodeDbPath(home);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE message (session_id TEXT, data TEXT)");
  const insert = db.prepare("INSERT INTO message VALUES ('ses_1', ?)");
  for (const message of messages) insert.run(message);
  db.close();
  return path;
}

export function writeCursor(home: string, rows: Record<string, unknown>): void {
  const path = cursorDbPath(home);
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE cursorDiskKV (key TEXT UNIQUE, value BLOB)");
  const insert = db.prepare("INSERT INTO cursorDiskKV VALUES (?, ?)");
  for (const [key, value] of Object.entries(rows)) {
    insert.run(
      key,
      Buffer.from(typeof value === "string" ? value : JSON.stringify(value)),
    );
  }
  db.close();
}

/** Runs a parser and returns its events with its outcome. */
export function run(parse: (emit: (event: UsageEvent) => void) => Parsed) {
  const events: UsageEvent[] = [];
  const parsed = parse((event) => events.push(event));
  return { ...parsed, events };
}

/** `[input, output, cacheRead, cacheWrite, reasoning]`, for short expectations. */
export function counts({ tokens }: UsageEvent): number[] {
  return [
    tokens.input,
    tokens.output,
    tokens.cacheRead,
    tokens.cacheWrite,
    tokens.reasoning,
  ];
}
