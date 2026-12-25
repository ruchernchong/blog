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
  ".claude/projects",
  ".config/claude/projects",
  "Library/Developer/Xcode/CodingAssistant/ClaudeAgentConfig/projects",
];
const NEEDLES = [Buffer.from('"usage"')];

export function parseClaude(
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
  const merged = new MergedEvents();
  for (const file of files) {
    try {
      const events = cachedEvents(cache, file, () => readFile(file));
      for (const event of events) merged.add(event);
    } catch (error) {
      errors.push(`${file.path}: ${errorMessage(error)}`);
    }
  }
  // `output` includes thinking until here, so that repeated lines merge on the
  // raw totals.
  for (const { tokens } of merged.events) {
    tokens.output = Math.max(tokens.output - tokens.reasoning, 0);
  }
  return {
    stats: finish(
      "claude",
      started,
      files.length,
      totalSize(files),
      merged.events,
      emit,
    ),
    error: errors.join("\n") || null,
  };
}

/**
 * Streaming writes one line per content block with the same message id, and
 * usage grows until the final line, so keep the largest value per field. The
 * first line seen owns the model, session and time. Merging per file and then
 * across files gives the same result as one pass, which is what makes caching
 * per file safe.
 */
class MergedEvents {
  readonly events: FileEvent[] = [];
  readonly #byKey = new Map<string, FileEvent>();

  add(event: FileEvent): void {
    if (event.key !== null) {
      const seen = this.#byKey.get(event.key);
      if (seen) {
        const { tokens } = seen;
        const next = event.tokens;
        tokens.input = Math.max(tokens.input, next.input);
        tokens.output = Math.max(tokens.output, next.output);
        tokens.cacheRead = Math.max(tokens.cacheRead, next.cacheRead);
        tokens.cacheWrite = Math.max(tokens.cacheWrite, next.cacheWrite);
        tokens.reasoning = Math.max(tokens.reasoning, next.reasoning);
        seen.effort = event.effort ?? seen.effort;
        return;
      }
      this.#byKey.set(event.key, event);
    }
    this.events.push(event);
  }
}

function readFile(file: LogFile): FileEvent[] {
  const merged = new MergedEvents();
  const fileSession = parse(file.path).name;
  eachMatchingLine(file.path, NEEDLES, (raw) => {
    const event = decode(raw, (line) => readLine(line, fileSession));
    if (event) merged.add(event);
  });
  return merged.events;
}

function readLine(line: JsonObject, fileSession: string): FileEvent | null {
  const timestamp = text(line.timestamp);
  const requestId = text(line.requestId);
  const uuid = text(line.uuid);
  const sessionId = text(line.sessionId);
  const effort = text(line.effort);
  const perTurnEffort = text(line.perTurnEffort);
  const message = optionalObject(line.message);
  if (!message) return null;
  const id = text(message.id);
  const model = text(message.model);
  const usage = optionalObject(message.usage);
  if (!usage) return null;
  const tokens = {
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite: count(usage.cache_creation_input_tokens),
    reasoning: count(
      optionalObject(usage.output_tokens_details)?.thinking_tokens,
    ),
  };
  if (!model || model === "<synthetic>") return null;
  const ts = parseTimestamp(timestamp);
  if (ts === null) return null;
  return {
    key: id || requestId || uuid || null,
    ts,
    agent: "claude",
    provider: "",
    model,
    // Subagent files carry their parent's sessionId, so they fold into it.
    session: sessionId || fileSession,
    effort: normaliseEffort(perTurnEffort) ?? normaliseEffort(effort),
    tokens,
  };
}
