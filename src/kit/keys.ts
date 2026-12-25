import { createPublicKey, verify } from "node:crypto";
import { CliError, writeLast } from "../core/errors.ts";
import { signedLines } from "./signed.ts";

/**
 * The public keys a kit manifest may be signed with, pinned in the binary. The private keys never leave RightNow's
 * secrets vault; only public keys live here.
 * Each value is the raw 32-byte Ed25519 public key in base64. There is no environment variable or flag that adds a
 * key: tests pass theirs to `verifyManifest` directly.
 *
 * Only the server that registers a kit signs; no run sandbox, log or CLI ever holds a private half. A second key,
 * kit-2026-12-b, was pinned until 2.6.25. It signed no kit.
 *
 * kit-2027-01-a follows kit-2026-12-a. Its private half was made inside a key service that gives none out, and it signs the
 * five lines of signed.ts.
 */
export const KIT_KEYS: Readonly<Record<string, string>> = Object.freeze({
  "kit-2026-12-a": "Gy28Gd3HwI5l0f6xcBcIWs/viYh1LnHTQnExS9yYgXc=",
  "kit-2027-01-a": "UWH0MN3IGJQU5HsYX9JRboSCRj0dumN4FA+fe7PbdrQ=",
});

/**
 * The keys that sign a kit's list itself, byte for byte. Every other key signs the five lines that name the list
 * (signed.ts): a key pinned later is read that way without a word here, and no kit can ask for the older form.
 */
export const RAW_KIT_KEYS: readonly string[] = Object.freeze(["kit-2026-12-a"]);

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

/** After a signature that does not verify: nothing of the kit was used, and a pull later takes a kit that verifies. */
const SIGNATURE_STEP = "Nothing of the kit was used. Pull the kit again later.";

export function verifyManifest(bytes: Uint8Array, signatureB64: string, keyId: string, keys: Readonly<Record<string, string>> = KIT_KEYS): void {
  if (!/^[A-Za-z0-9._-]{1,32}$/.test(keyId) || !Object.hasOwn(keys, keyId)) {
    throw new CliError("kit_key_unknown", "The kit is signed with a key this CLI does not know, so it is not used.", "refused", writeLast("Update the CLI the way it was installed, then run this again."));
  }
  const raw = Buffer.from(keys[keyId]!, "base64");
  if (raw.length !== 32) throw new CliError("kit_key_unknown", "A pinned kit key is malformed.", "refused", writeLast("Update the CLI the way it was installed, then run this again."));
  if (!/^[A-Za-z0-9+/]{86}==$/.test(signatureB64)) throw new CliError("kit_signature_bad", "The kit's signature does not verify, so it is not used.", "refused", writeLast(SIGNATURE_STEP));
  const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: "der", type: "spki" });
  if (!verify(null, RAW_KIT_KEYS.includes(keyId) ? bytes : signedLines("kit-manifest", keyId, bytes), key, Buffer.from(signatureB64, "base64"))) {
    throw new CliError("kit_signature_bad", "The kit's signature does not verify, so it is not used.", "refused", writeLast(SIGNATURE_STEP));
  }
}
