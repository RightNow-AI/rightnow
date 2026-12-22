/**
 * The release's second signature, SHA256SUMS.sshsig: the same release key over the same SHA256SUMS, in the form ssh's own
 * `ssh-keygen -Y verify` reads (PROTOCOL.sshsig in OpenSSH). A stock Mac has no OpenSSL that can check Ed25519, but every
 * macOS the CLI runs on has that ssh-keygen, so scripts/install.sh checks the release there with nothing to install.
 *
 * It says nothing SHA256SUMS.sig does not say. What is signed starts with "SSHSIG" and names this one use (SSH_NAMESPACE),
 * so neither signature can be passed off as the other, or as an ssh sign-in.
 */
import { createHash, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

export const SSH_SIG_FILE = "SHA256SUMS.sshsig";
export const SSH_NAMESPACE = "rightnow-release";

const field = (value: Uint8Array | string): Buffer => {
  const bytes = Buffer.from(value as Uint8Array);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(bytes.length);
  return Buffer.concat([length, bytes]);
};

function keyBlob(key: KeyObject): Buffer {
  if (key.asymmetricKeyType !== "ed25519") throw new Error("the release key must be Ed25519");
  const der = key.export({ type: "spki", format: "der" });
  return Buffer.concat([field("ssh-ed25519"), field(der.subarray(der.length - 32))]);
}

/** The key as ssh writes it after the word ssh-ed25519: what install.sh pins as RELEASE_KEY_SSH. */
export const sshPublicKey = (key: KeyObject): string => keyBlob(key).toString("base64");

const signedBytes = (message: Uint8Array): Buffer =>
  Buffer.concat([Buffer.from("SSHSIG"), field(SSH_NAMESPACE), field(""), field("sha512"), field(createHash("sha512").update(message).digest())]);

function armored(key: KeyObject, signature: Uint8Array): string {
  const version = Buffer.from([0, 0, 0, 1]);
  const blob = Buffer.concat([Buffer.from("SSHSIG"), version, field(keyBlob(key)), field(SSH_NAMESPACE), field(""), field("sha512"),
    field(Buffer.concat([field("ssh-ed25519"), field(signature)]))]);
  return `-----BEGIN SSH SIGNATURE-----\n${blob.toString("base64").match(/.{1,70}/g)!.join("\n")}\n-----END SSH SIGNATURE-----\n`;
}

/** `message` signed by `privateKey`, as the text of an .sshsig file. */
export function sshSign(message: Uint8Array, privateKey: KeyObject): string {
  return armored(createPublicKey(privateKey), sign(null, signedBytes(message), privateKey));
}

/** Whether `text` is exactly the file sshSign writes for `message` and this key: one spelling, nothing beside it. */
export function sshVerifies(message: Uint8Array, text: string, key: KeyObject): boolean {
  const body = /^-----BEGIN SSH SIGNATURE-----\n([A-Za-z0-9+/=\n]{1,1000})\n-----END SSH SIGNATURE-----\n$/.exec(text)?.[1];
  if (!body) return false;
  const blob = Buffer.from(body.replaceAll("\n", ""), "base64");
  if (blob.length < 64) return false;
  const signature = blob.subarray(blob.length - 64);
  return armored(key, signature) === text && verify(null, signedBytes(message), key, signature);
}
