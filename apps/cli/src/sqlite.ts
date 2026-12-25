import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

/** Opens another app's database as it is now, ignoring any write-ahead log. */
export function openImmutable(path: string): DatabaseSync {
  const url = pathToFileURL(path);
  url.search = "immutable=1&mode=ro";
  return new DatabaseSync(url, { readOnly: true });
}

/**
 * Opens another app's live database read-only. On macOS Bun uses the system
 * SQLite, which cannot open a write-ahead-log database read-only once its
 * `-wal` and `-shm` files are gone. With no `-wal` file everything is in the
 * main file, so reading that alone is complete; with one, the error stands
 * rather than silently missing rows.
 */
export function openReadOnly(path: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    // SQLite opens lazily, so read something to surface the failure here.
    db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get();
    return db;
  } catch (error) {
    db?.close();
    if (existsSync(`${path}-wal`)) throw error;
    return openImmutable(path);
  }
}

/** The bytes of a TEXT or BLOB column as text, or null for any other type. */
export function columnText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.length).toString();
  }
  return null;
}
