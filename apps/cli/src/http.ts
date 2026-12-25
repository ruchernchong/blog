const BODY_LIMIT = 1 << 20;
const TIMEOUT_MS = 30_000;

export interface HttpResponse {
  status: number;
  headers: Headers;
  body: string;
}

/**
 * Sends a request and reads up to 1 MiB of its body, whatever the status. A POST
 * never follows a redirect: that could hand its body, which may be a refresh
 * token, to another host, or turn it into a GET that looks like it worked.
 */
export async function request(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = TIMEOUT_MS,
): Promise<HttpResponse> {
  const response = await fetch(url, {
    redirect: init.method === "POST" ? "manual" : "follow",
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const { bytes } = await readUpTo(response, BODY_LIMIT);
  return {
    status: response.status,
    headers: response.headers,
    body: bytes.toString("utf8"),
  };
}

/** Downloads a file, refusing anything over `limit` bytes. */
export async function download(
  url: string,
  limit: number,
  timeoutMs: number,
): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { "user-agent": "agent-usage" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { bytes, complete } = await readUpTo(response, limit);
  if (!complete) throw new Error(`larger than ${limit} bytes`);
  return bytes;
}

async function readUpTo(
  response: Response,
  limit: number,
): Promise<{ bytes: Buffer; complete: boolean }> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      length += value.length;
      if (length > limit) {
        await reader.cancel();
        return {
          bytes: Buffer.concat(chunks).subarray(0, limit),
          complete: false,
        };
      }
    }
  }
  return { bytes: Buffer.concat(chunks), complete: true };
}
