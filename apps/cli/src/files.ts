import {
  type BigIntStats,
  closeSync,
  type Dirent,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
} from "node:fs";
import { join } from "node:path";

export interface LogFile {
  path: string;
  size: number;
  /** Changes whenever the file does; see {@link stampOf}. */
  stamp: string;
}

/**
 * Identifies a file's content without reading it. ctime is included because,
 * unlike mtime, a program cannot set it back after rewriting a file.
 */
export function stampOf(stat: BigIntStats): string {
  return `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
}

/**
 * Regular files under `root` whose name passes `accept`, sorted by the bytes of
 * their names within each folder. The order matters: the first file to log a Claude message owns
 * its date and, unless a copy names its owner, its session. Symlinks are not followed, and anything missing or
 * unreadable is skipped, so one bad folder never stops the rest.
 */
export function listFiles(
  root: string,
  accept: (name: string) => boolean,
): LogFile[] {
  const files: LogFile[] = [];
  const walk = (dir: string) => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) =>
      Buffer.compare(Buffer.from(a.name), Buffer.from(b.name)),
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile() && accept(entry.name)) {
        let stat: BigIntStats;
        try {
          stat = lstatSync(path, { bigint: true });
        } catch {
          continue;
        }
        files.push({ path, size: Number(stat.size), stamp: stampOf(stat) });
      }
    }
  };
  walk(root);
  return files;
}

export function totalSize(files: LogFile[]): number {
  return files.reduce((sum, file) => sum + file.size, 0);
}

const NEWLINE = 10;
let buffer = Buffer.allocUnsafeSlow(1 << 20);

/**
 * Calls `onLine` with each line that contains one of `needles`, in file order.
 * Most of a log is message text with no usage in it, so finding the needles in
 * the raw bytes first avoids decoding and parsing almost all of the file.
 */
export function eachMatchingLine(
  path: string,
  needles: readonly Buffer[],
  onLine: (line: string) => void,
): void {
  const fd = openSync(path, "r");
  try {
    let length = 0;
    for (;;) {
      if (length === buffer.length) {
        const larger = Buffer.allocUnsafeSlow(buffer.length * 2);
        buffer.copy(larger, 0, 0, length);
        buffer = larger;
      }
      const read = readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) {
        // The last line may have no newline.
        matchLines(buffer.subarray(0, length), needles, onLine);
        return;
      }
      const lastNewline = buffer
        .subarray(length, length + read)
        .lastIndexOf(NEWLINE);
      if (lastNewline === -1) {
        length += read;
        continue;
      }
      const complete = length + lastNewline + 1;
      length += read;
      matchLines(buffer.subarray(0, complete), needles, onLine);
      buffer.copyWithin(0, complete, length);
      length -= complete;
    }
  } finally {
    closeSync(fd);
  }
}

function matchLines(
  lines: Buffer,
  needles: readonly Buffer[],
  onLine: (line: string) => void,
): void {
  const next = needles.map((needle) => lines.indexOf(needle));
  for (;;) {
    let hit = -1;
    for (const at of next) {
      if (at !== -1 && (hit === -1 || at < hit)) hit = at;
    }
    if (hit === -1) return;
    const start = lines.lastIndexOf(NEWLINE, hit) + 1;
    const newline = lines.indexOf(NEWLINE, hit);
    const end = newline === -1 ? lines.length : newline;
    onLine(lines.toString("utf8", start, end));
    needles.forEach((needle, i) => {
      const at = next[i] ?? -1;
      if (at !== -1 && at < end) next[i] = lines.indexOf(needle, end);
    });
  }
}
