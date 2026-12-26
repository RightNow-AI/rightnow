import { nextLine, nextStep } from "../core/output.ts";

/**
 * Months later a fresh agent changes the model, the engine or the driver and knows nothing of the kit in the program. So
 * once a kit is in use, one line goes to the notes that every agent in the project reads, if the person says yes: the run and
 * the check. Both are this CLI's own words, a run's ID and the folder that the person chose, and nothing that a kit brought.
 */
const projectLine = (run: string, dir: string): string =>
  `This project uses a RightNow kit (run ${run}). Before a change of the model, the engine, the GPU or its driver, and again after it, run: ${nextLine(nextStep(["kit", "check"], { name: "dir", value: dir }))}`;
/** What an agent does with it. The file is the person's, so it is asked for on its own, once, and nothing else in it is touched. */
const PROJECT_STEP = "Once the kit is in use, ask once: \"May I add one line to this project's AGENTS.md or CLAUDE.md, so that whoever changes the model, the engine or the driver checks the kit first? It names the run and the kit's folder.\" Show data.project_line. Only with a yes add that line as it is, to the file that is there, and change nothing else in it. A no is the end of it.";
/**
 * Both, or nothing. The line stays in the project for good and every agent reads it, so it is one line whatever the folder is
 * called: a path with any other sign than these gets none.
 */
export const forProject = (run: string, dir: string): { project_line?: string; project_step?: string } =>
  /^[A-Za-z0-9 _./\\=:,+-]+$/.test(dir) && /^[A-Za-z0-9_-]+$/.test(run) ? { project_line: projectLine(run, dir), project_step: PROJECT_STEP } : {};
