/**
 * `rightnow --interactive`: our screens, asked for by name, for this one call. An editor's terminal opens them by itself since 2.6.50
 * (profiles.ts screensHere), so nothing names this way any more, and it goes on working. It is kept nowhere: no file, no setting, no
 * variable of the environment. It never says that a person is here: no yes hangs on it (profiles.ts personHere).
 */
let open = false;
export const screensAsked = (): boolean => open;
export async function withScreens<T>(does: () => Promise<T>): Promise<T> {
  const before = open;
  open = true;
  try { return await does(); } finally { open = before; }
}
export const INTERACTIVE = {
  person: "Our screens are for a person at a terminal. A coding agent, a script and a pipe get plain answers.", person_step: "Nothing was changed. In your own terminal run rightnow.",
  yes: "This yes needs a terminal of your own, outside the editor. Run there:",
} as const;
