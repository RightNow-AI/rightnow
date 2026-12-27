import { closeOwnConsole } from "./own-console.ts";

// The first thing that main.ts takes in, so this runs before any other part of the program is read: a window that Windows opened for this
// program alone goes at once. Only in the built program: from source and in a test, main.ts itself decides.
if (Bun.main.includes("~BUN")) closeOwnConsole();
