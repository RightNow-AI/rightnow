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
 * practice one, and where `keys` holds anything but what scripts/work-key.json holds. It stands outside src/own, because
 * whoever packs a signed release holds its programs to the same key.
 *
 * Before a key ends, the next one stands beside it, so that no run stops on that day: two at the most, the one that ends
 * first in front, and `ends` says of each until when it signs. Which of the two signs a piece is RightNow's choice.
 *   keys: { "<first>": "<public key>", "<next>": "<public key>" }, ends: { "<first>": "2027-03-24T00:00:00Z", "<next>": "<its end>" }
 *
 * Once a release went out with this, the road is shut by the server, never by null in a later release: whoever lent a
 * computer would update, and have no `rightnow connect --stop` and no `--remove-python` any more.
 */
export interface Opening {
  program: { version: string; sha256: string };
  keys: Readonly<Record<string, string>>;
  ends?: Readonly<Record<string, string>>;
  terms: string;
}
/**
 * The local program command and its Python helper enter a release together (own/road.ts, scripts/left-out.ts). In the release they
 * are still shut: nobody reads a word of them before RightNow's own list says that it takes such a run (PROGRAM_DOOR in own/ship.ts).
 */
export const THEIR_PROGRAM = true;
export const OPENING: Opening | null = {"program":{"version":"0.5.11","sha256":"7251c492b50b5d90bc66c11601c81df677d885c1087f653af02f88e0331f2b84"},"keys":{"work-2027-01-a":"89DsNBLoHBIVAFFUcfJ2UAh3TYP4PH8Ba7pnngmvKSQ="},"terms":"2026-12-25.1"};
