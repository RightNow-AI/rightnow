import { AsyncLocalStorage } from "node:async_hooks";

/** Set while the CLI answers a person at their own terminal, with the flags that they typed. A pipe, an agent, --json and MCP have none. */
const screen = new AsyncLocalStorage<{ typed: ReadonlySet<string> }>();
export const onPersonsScreen = <T>(typed: Iterable<string>, does: () => T): T => screen.run({ typed: new Set(typed) }, does);
export const personsScreen = (): boolean => screen.getStore() !== undefined;
/** The flags that this person typed, or undefined where nobody reads a screen. */
export const typedHere = (): ReadonlySet<string> | undefined => screen.getStore()?.typed;
