import { shellQuote } from "../core/output.ts";
import { isOwnPython, withOwnPython } from "../own/road.ts";
import { openStep, type StepKit } from "./local.ts";
import { pythonOf } from "./step-check.ts";
import { lackedOf, listedNames, papersOf } from "./step-lacks.ts";

type Env = Record<string, string | undefined>;
/** Set by the build of a release that leaves src/own out (own/road.ts): no Python of ours is ever found there, and its words are not in it. */
declare const OWN_ROAD_LEFT_OUT: true | undefined;

/**
 * The Python that `rightnow connect` made on this computer, where it has every package of the kit and the person's own lacks
 * one of those that the kit names: the kit's check and its server then use it by themselves (own/environment.ts). Null: none is
 * here, theirs has them all, or this one lacks something too. It is asked for the names of what is installed in it, and
 * nothing of the kit is started. A kit for the person's own engine works in the Python of that engine, so none is named for it.
 */
export async function madePython(kit: StepKit, env: Env): Promise<string | null> {
  const { runtime, engine } = kit.step, plain = (v: string | null | undefined): string | undefined => v?.split("+")[0];
  // Where none of ours lies here, theirs is not looked at.
  if (engine || withOwnPython(env, runtime, null) === env) return null;
  const on = withOwnPython(env, runtime, pythonOf(env)), python = pythonOf(on);
  if (python === null || !isOwnPython(python, on)) return null;
  const listed = listedNames(kit), has = await papersOf(listed, on);
  // The versions of what the kit names, and of the rest of its list that it is there with all that it asks for.
  return has !== null && [runtime, ...runtime.packages].every(p => plain(has.found[p.name]?.version) === plain(p.version)) && lackedOf(listed, has).length === 0 ? python : null;
}
/** The one line of that Python for the person's own program. A kit with a server of its own is started by kit serve, which finds it. */
const startOf = (kit: StepKit, python: string): string | null => kit.step.serve ? null : `${shellQuote(python)} your_program.py`;
/** What is said of it, for a person and for an agent. */
export const madeSays = (kit: StepKit): string[] => typeof OWN_ROAD_LEFT_OUT === "undefined" ? ["The Python that rightnow connect made here has all that this kit needs.",
  `Its check${kit.step.serve ? " and its server use" : " uses"} that one by ${kit.step.serve ? "themselves" : "itself"}, so nothing has to be installed.`] : [];
/** The line for their own program, as a text gives it. */
export function startText(kit: StepKit, python: string): string[] {
  const line = startOf(kit, python);
  return line === null ? [] : ["This line starts your own program with that Python:", `  ${line}`];
}
/** The same as a member of the answer. */
export interface Made { path: string; says: string; start?: string }
export function madeData(kit: StepKit, python: string): { made_python: Made } {
  const start = startOf(kit, python);
  return { made_python: { path: python, says: madeSays(kit).join(" "), ...(start !== null && { start }) } };
}
/** Of a kit that was just pulled into this folder: both, or null where nothing is to be said. The kit lies there whole, so a look that fails takes nothing from the pull. */
export async function pulledPython(dir: string, keys: Readonly<Record<string, string>> | undefined, env: Env): Promise<{ data: { made_python: Made }; lines: string[] } | null> {
  try {
    const kit = await openStep(dir, keys), python = kit && await madePython(kit, env);
    return python ? { data: madeData(kit!, python), lines: [...madeSays(kit!), ...startText(kit!, python)] } : null;
  } catch { return null; }
}
