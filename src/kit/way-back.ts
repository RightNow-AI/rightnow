/**
 * The way back to the original, in one line, said before a kit starts and once it has ended. It never needs a file of the
 * kit. Which of them is said is decided by what the kit is: a server of its own, a kernel inside the person's engine, or a
 * faster way for their own program to call the model.
 */
export const BACK = {
  /** The kit's server takes the place of theirs. */
  server: "Back to the original: stop the kit, then start your own server as before.",
  /** The kit's server stands beside theirs, which runs on. */
  beside: "Back to the original: point your traffic at your own server, then stop the kit.",
  /** The kit's server has ended. */
  ended: "Back to the original: start your own server as you did before the kit.",
  /** The kit's server was stopped, and theirs may have run on beside it. */
  stopped: "Back to the original: your own server. If it is off, start it as before the kit.",
  engine: "Back to the original: start your engine by your own line, as before the kit.",
  call: "Back to the original: load your model as before, without the kit's lines.",
} as const;
