import { existsSync } from "node:fs";
import { delimiter, isAbsolute, resolve } from "node:path";

type Env = Readonly<Record<string, string | undefined>>;
/**
 * On a Mac /usr/bin holds stand-ins for the developer tools, python3 among them: with no such tools installed, starting one
 * opens a window that offers to install them. Nothing is installed here, so they then count as not there.
 */
export const toolsOfMac = (env: Env, exists: (path: string) => boolean = existsSync): boolean =>
  [env.DEVELOPER_DIR, "/Library/Developer/CommandLineTools/usr/bin", "/Applications/Xcode.app/Contents/Developer"].some(p => !!p && isAbsolute(p) && exists(p));

/** Where python3 is looked for: the PATH as it is, without the folder of the stand-ins where they are nothing else. */
export function pathForPython(path: string, env: Env, platform: string = process.platform, exists?: (path: string) => boolean): string {
  return platform !== "darwin" || toolsOfMac(env, exists) ? path : path.split(delimiter).filter(f => resolve(f) !== "/usr/bin").join(delimiter);
}
