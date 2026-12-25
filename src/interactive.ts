/**
 * `rightnow --interactive`: whoever typed it wants our screens in an editor's terminal, for this one call. It is kept nowhere: no file, no
 * setting, no variable of the environment, so nothing that lies in a project or that an agent wrote can switch it on. It says that screens may
 * open, and never that a person is here: no yes hangs on it (profiles.ts personHere), and nothing that an agent reads names it as a way on.
 */
let open = false;
export const screensAsked = (): boolean => open;
export async function withScreens<T>(does: () => Promise<T>): Promise<T> {
  const before = open;
  open = true;
  try { return await does(); } finally { open = before; }
}
export const INTERACTIVE = {
  asks: "Are you a person at this terminal? rightnow --interactive opens our screens here.",
  person: "Our screens are for a person at a terminal. A coding agent, a script and a pipe get plain answers.", person_step: "Nothing was changed. In your own terminal run rightnow.",
  yes: "This yes needs a terminal of your own, outside the editor. Run there:",
} as const;
