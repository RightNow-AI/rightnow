/**
 * The pull link of a kit answer: the archive's address under RightNow's own name, and the short-lived token that opens
 * it (contracts/cli-api.md, `pull_link`). The token is a secret for as long as it lives. It is held in a private field,
 * so no error, no JSON and no print of the link shows it, and `headerFor` is the only way out of it: one header, for a
 * request to this link's own address and to no other.
 */

/** The one host a pull link names, matched exactly: a token is never sent to any other. */
export const PULL_LINK_HOST = "kits.rightnowai.co";

/** The longest a pull link is good for. No wait for a busy answer outlasts it. */
const LINK_MS = 300_000;

/** The most characters a token has. */
const TOKEN_MAX = 1200;

/** `rnpull_1.<key id>.<claims>.<signature>`: only these characters ever reach a header. */
const TOKEN = /^rnpull_1\.[a-z0-9-]{1,32}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/;

/** `/kits/<order>/<kit>.tar`, and nothing behind it. */
const PATH = /^\/kits\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9_-]{1,128}\.tar$/;

export class PullLink {
  /** The link's address, as text, so that nothing can change it on the way to the request. */
  readonly href: string;
  readonly #token: string;
  readonly #over: number;

  private constructor(href: string, token: string, goodMs: number) {
    this.href = href;
    this.#token = token;
    this.#over = performance.now() + goodMs;
  }

  /**
   * The link an answer carries, or null when it carries none that this CLI takes: HTTPS on PULL_LINK_HOST, written
   * exactly as an address is (no port, no user, no query, no fragment), with a token of the one form. A link of any other
   * form is as if it were not there: the pull goes on with the signed address, and the token goes nowhere.
   */
  static read(raw: unknown): PullLink | null {
    if (typeof raw !== "object" || raw === null) return null;
    const { url, token, expires_utc: expires } = raw as Record<string, unknown>;
    if (typeof url !== "string" || typeof token !== "string" || typeof expires !== "string") return null;
    if (token.length > TOKEN_MAX || !TOKEN.test(token)) return null;
    const until = Date.parse(expires);
    if (Number.isNaN(until)) return null;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (u.href !== url || u.protocol !== "https:" || u.host !== PULL_LINK_HOST || u.username !== "" || u.password !== "" || u.search !== "" || u.hash !== "" || !PATH.test(u.pathname)) return null;
    // This machine's clock may be wrong, so it only ever shortens a wait. Whether the link is over, its host says.
    const left = until - Date.now();
    return new PullLink(url, token, left > 0 && left < LINK_MS ? left : LINK_MS);
  }

  /** How long a wait for this link may still take, counted on a clock that only moves forward. */
  leftMs(): number {
    return Math.max(0, this.#over - performance.now());
  }

  /** The header that opens a request to `to`: the token for this link's own address, and nothing for any other. */
  headerFor(to: URL): Record<string, string> {
    return to.href === this.href ? { Authorization: `Bearer ${this.#token}` } : {};
  }
}
