import { createHash } from "node:crypto";

/**
 * What every later key signs: five lines that name the item, each ended by one line feed, and nothing around them. The
 * reader makes them itself, from the kind that it expects, the key that is named and the bytes that it holds. It never
 * reads such a text from outside, so there is nothing to parse, and a signature given for one kind never passes for
 * another, also under one key. Which keys sign an older form stands beside each table of keys (RAW_KIT_KEYS in keys.ts),
 * never in the item.
 */
export function signedLines(kind: string, keyId: string, item: Uint8Array): Buffer {
  return Buffer.from(`rightnow-signed.v1\n${kind}\n${keyId}\n${item.byteLength}\n${createHash("sha256").update(item).digest("hex")}\n`, "utf8");
}
