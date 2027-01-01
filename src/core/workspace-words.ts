/** An address that RightNow's own makers wrote around an internal number, always with its 32 digits. It picks a workspace on a command line, and no sentence shows it. */
const MADE = /^(?:rn-co|rn-sso|personal|erased)-[0-9a-f]{32}$/;
/** The short address that a person gave a workspace, or undefined. */
export const typedSlug = (slug: unknown): string | undefined => typeof slug === "string" && slug !== "" && !MADE.test(slug) ? slug : undefined;
/** A workspace in an answer or an error, by its address or its one ID. Never by its name, which is a text that somebody typed. */
export const workspaceAt = (slug: unknown, id: string): string => typedSlug(slug) === undefined ? `Workspace ID ${id}` : `Workspace ${slug} (API ID ${id})`;
