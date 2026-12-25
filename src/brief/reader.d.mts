/** One thing that the form says of a brief. `stops`: with it nothing is sent. The others are for the person to know. */
export interface Problem { word: string; fact: string; says: string; stops: boolean }
/** What is taken for a fact that nobody could say, with the form's own sentence for it. */
export interface Assumed { fact: string; value: unknown; says: string }
export type Brief = Record<string, unknown>;
export interface Measured {
  traffic: { open_usual?: number; open_peak?: number; prompt?: [number, number]; answer?: [number, number]; longest?: number; days?: number };
  seen: { requests: number; looks: number; page: boolean; unread: number; tokens: string | null };
}
export interface Reader {
  opened(raw: string | Uint8Array): [Brief, []] | [null, Problem[]];
  check(brief: unknown): Problem[];
  complete(brief: unknown): [Brief, Assumed[]];
  measure(lines: readonly string[], now: number): Measured;
}
export function reader(form: unknown): Reader;
