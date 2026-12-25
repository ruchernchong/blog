export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
}

export interface UsageEvent {
  /** Unix milliseconds. */
  ts: number;
  agent: string;
  /** Empty when the agent bills through one provider; see `resolveProvider`. */
  provider: string;
  model: string;
  /** The agent's own session id; empty when it records none. */
  session: string;
  /** Recorded effort for this request; never inferred from token counts. */
  effort: string | null;
  tokens: Tokens;
}

export interface ParserStats {
  agent: string;
  durationMs: number;
  files: number;
  bytes: number;
  events: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
}

/**
 * `stats` is null when the agent isn't on this machine, or with an `error` when
 * its parser stopped part-way and may already have emitted events. An `error`
 * beside stats lists the files that could not be read.
 */
export interface Parsed {
  stats: ParserStats | null;
  error: string | null;
}

export type Emit = (event: UsageEvent) => void;

export const NOT_DETECTED: Parsed = { stats: null, error: null };

export function emptyTokens(): Tokens {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
}

export function addTokens(total: Tokens, tokens: Tokens): void {
  total.input += tokens.input;
  total.output += tokens.output;
  total.cacheRead += tokens.cacheRead;
  total.cacheWrite += tokens.cacheWrite;
  total.reasoning += tokens.reasoning;
}

/** Emits every event and returns the parser's stats. */
export function finish(
  agent: string,
  started: number,
  files: number,
  bytes: number,
  events: UsageEvent[],
  emit: Emit,
): ParserStats {
  const total = emptyTokens();
  for (const event of events) {
    addTokens(total, event.tokens);
    emit(event);
  }
  return {
    agent,
    durationMs: Math.floor(performance.now() - started),
    files,
    bytes,
    events: events.length,
    inputTokens: total.input,
    outputTokens: total.output,
    cacheReadTokens: total.cacheRead,
    cacheWriteTokens: total.cacheWrite,
    reasoningTokens: total.reasoning,
  };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
