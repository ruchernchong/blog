import { existsSync } from "node:fs";
import { join, parse } from "node:path";
import {
  count,
  decode,
  type JsonObject,
  normaliseEffort,
  optionalObject,
  parseTimestamp,
  text,
} from "./decode.ts";
import {
  cachedEvents,
  type EventCache,
  type FileEvent,
} from "./event-cache.ts";
import {
  eachMatchingLine,
  type LogFile,
  listFiles,
  totalSize,
} from "./files.ts";
import {
  type Emit,
  errorMessage,
  finish,
  NOT_DETECTED,
  type Parsed,
} from "./usage-event.ts";

const ROOTS = [
  ".codex/sessions",
  ".codex/archived_sessions",
  "Library/Developer/Xcode/CodingAssistant/codex/sessions",
];
const NEEDLES = ['"model"', '"turn_context"', '"token_count"'].map((needle) =>
  Buffer.from(needle),
);

export function parseCodex(
  home: string,
  cache: EventCache,
  emit: Emit,
): Parsed {
  const roots = ROOTS.map((root) => join(home, root));
  if (!roots.some((root) => existsSync(root))) return NOT_DETECTED;
  const started = performance.now();
  const files = roots.flatMap((root) =>
    listFiles(root, (name) => name.endsWith(".jsonl")),
  );
  const errors: string[] = [];
  const events: FileEvent[] = [];
  for (const file of files) {
    try {
      for (const event of cachedEvents(cache, file, () => readFile(file))) {
        events.push(event);
      }
    } catch (error) {
      errors.push(`${file.path}: ${errorMessage(error)}`);
    }
  }
  return {
    stats: finish(
      "codex",
      started,
      files.length,
      totalSize(files),
      events,
      emit,
    ),
    error: errors.join("\n") || null,
  };
}

interface TokenUsage {
  input: number;
  cached: number;
  output: number;
  reasoning: number;
}

interface CodexLine {
  kind: string;
  timestamp: string;
  payloadKind: string;
  model: string;
  effort: string;
  last: TokenUsage | null;
  total: TokenUsage | null;
}

function readFile(file: LogFile): FileEvent[] {
  // Rollout file names carry the session's uuid and survive archiving.
  const session = parse(file.path).name;
  const events: FileEvent[] = [];
  let model = "";
  let firstModel = "";
  let effort: string | null = null;
  let previousTotal: TokenUsage | null = null;
  eachMatchingLine(file.path, NEEDLES, (raw) => {
    const line = decode(raw, readLine);
    if (!line) return;
    // A new context clears the previous turn's setting when absent.
    if (line.kind === "turn_context") effort = normaliseEffort(line.effort);
    if (line.model) {
      model = line.model;
      firstModel ||= line.model;
    }
    const { last, total } = line;
    if (line.payloadKind !== "token_count" || !last) return;
    // Codex re-emits token_count without a new turn (the cumulative total is
    // unchanged); counting last_token_usage again would double it.
    if (total) {
      if (previousTotal && sameUsage(previousTotal, total)) return;
      previousTotal = total;
    }
    const ts = parseTimestamp(line.timestamp);
    if (ts === null) return;
    events.push({
      key: null,
      ts,
      agent: "codex",
      provider: "",
      model,
      session,
      effort,
      tokens: {
        input: Math.max(last.input - last.cached, 0),
        output: Math.max(last.output - last.reasoning, 0),
        cacheRead: last.cached,
        cacheWrite: 0,
        reasoning: last.reasoning,
      },
    });
  });
  // token_count can precede the first turn_context, so attribute those events
  // to the session's first model.
  for (const event of events) event.model ||= firstModel || "unknown";
  return events;
}

function readLine(line: JsonObject): CodexLine | null {
  const kind = text(line.type);
  const timestamp = text(line.timestamp);
  const payload = optionalObject(line.payload);
  if (!payload) return null;
  const info = optionalObject(payload.info);
  return {
    kind,
    timestamp,
    payloadKind: text(payload.type),
    model: text(payload.model),
    effort: text(payload.effort),
    last: readUsage(info?.last_token_usage),
    total: readUsage(info?.total_token_usage),
  };
}

function readUsage(value: unknown): TokenUsage | null {
  const usage = optionalObject(value);
  if (!usage) return null;
  return {
    input: count(usage.input_tokens),
    cached: count(usage.cached_input_tokens),
    output: count(usage.output_tokens),
    reasoning: count(usage.reasoning_output_tokens),
  };
}

function sameUsage(a: TokenUsage, b: TokenUsage): boolean {
  return (
    a.input === b.input &&
    a.cached === b.cached &&
    a.output === b.output &&
    a.reasoning === b.reasoning
  );
}
