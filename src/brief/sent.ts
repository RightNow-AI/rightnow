import { CliError, usage } from "../core/errors.ts";

/**
 * What a sent file of numbers is called from then on: RightNow's reference of it, a dot, and the digest of the very file that
 * the person read. `rightnow brief --send` gives this text, `--brief` takes it, and the Start link carries it behind its #.
 * The check sends the reference alone. The page holds the digest against what it shows, so other numbers never stand there.
 */

/**
 * Whether these numbers may be sent. While it is closed nobody is asked about sending, and --send and --brief say so before
 * anything else happens. A test opens the second one for itself.
 */
export const SENDING_OPEN: boolean = false;
export const SENDS: { open: boolean } = { open: SENDING_OPEN };

/** The text without its ends, for the patterns of a link. */
export const SENT = "[0-9a-f]{32}\\.[0-9a-f]{64}";
const WHOLE = new RegExp(`^${SENT}$`), BEHIND = new RegExp(`[#&]yours=(${SENT})$`);

export const sentText = (ref: string, sha256: string): string => `${ref}.${sha256}`;
/** The part that a check sends. */
export const refOf = (sent: string): string => sent.slice(0, 32);

/** `--brief` as it was typed. Undefined: it was not. */
export function sentOf(typed: string | undefined, several: boolean): string | undefined {
  if (typed === undefined) return;
  if (!SENDS.open) throw new CliError("brief_refused", "This version of rightnow does not take your server's numbers into a check yet.", "refused",
    WHOLE.test(typed) ? "Leave out --brief. The run starts without them. Nothing was sent." : "To fill this check from a file of rightnow brief, use --from-brief FILE. The file stays here. Nothing was sent.", { data: { reason: "not_open", sent: false } });
  if (!WHOLE.test(typed)) throw usage("--brief takes data.brief of rightnow brief --send, unchanged.", "It is no file. Nothing was sent.");
  if (several) throw usage("--brief goes with one model.", "Nothing was sent.");
  return typed;
}

/** The link with these numbers, behind its reference where it has one. */
export const withSent = (link: string, sent: unknown): string => typeof sent === "string" ? `${link}${link.includes("#") ? "&" : "#"}yours=${sent}` : link;
/** A link in two: what stands before these numbers, and they themselves. */
export function splitSent(link: string): [string, string | undefined] {
  const found = BEHIND.exec(link);
  return found ? [link.slice(0, found.index), found[1]] : [link, undefined];
}

/** The numbers wait for one Start, and not for ever. */
export const sentGone = (): CliError => new CliError("brief_refused", "The numbers of this --brief are gone. They wait 23 hours, and one Start takes them.", "refused",
  "Nothing was started. Check again without --brief, or make the file again with rightnow brief and ask the person.", { data: { reason: "brief_gone" }, retry: false });
export const sentNotTaken = (): CliError => new CliError("brief_refused", "RightNow takes no numbers of your server into a check right now.", "refused",
  "The model was not sent. Check again without --brief. The run starts without them.", { data: { reason: "not_open", sent: false }, retry: false });
