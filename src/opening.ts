/**
 * Whether a release opens runs on a customer's own computer. This one line decides it, and nothing else does: the command
 * `rightnow connect`, its help, the guide's part, the doctor's and the check's answer, the work key and the measuring
 * program all follow it. Null: that road is closed, and a build leaves all of it out (scripts/targets.ts).
 *
 * Open, on one line, for example:
 *   { program: { version: "1.2.3", sha256: "<64 digits>" }, keys: { "<key id>": "<public key>" }, terms: "2027-01-01.1" }
 *
 * `program` names the measuring program, by its number and one digest over all its files with the key in it. The files lie
 * in program.json, and one that differs starts nothing. `keys` holds the public half of the key that signs work, and `terms`
 * the version of the terms that are accepted on the Start page. A release is refused where one of the three is missing or a
 * practice one, and where `keys` holds anything but the one key of scripts/work-key.json. It stands outside src/own, because
 * whoever packs a signed release holds its programs to the same key.
 *
 * Once a release went out with this, the road is shut by the server, never by null in a later release: whoever lent a
 * computer would update, and have no `rightnow connect --stop` and no `--remove-python` any more.
 */
export interface Opening {
  program: { version: string; sha256: string };
  keys: Readonly<Record<string, string>>;
  terms: string;
}
export const OPENING: Opening | null = {"program":{"version":"0.5.4","sha256":"d7d29857bc461694cb3f1f4eb43826311fd458ed3881416c0483b3859ed6c288"},"keys":{"work-2027-01-a":"89DsNBLoHBIVAFFUcfJ2UAh3TYP4PH8Ba7pnngmvKSQ="},"terms":"2026-12-25.1"};
