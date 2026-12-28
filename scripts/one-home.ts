import { join } from "node:path";
import { lockAt } from "../src/kit/local.ts";
import { fromHere } from "../src/own/where.ts";

/**
 * One home folder and several computers, for .github/walk-containers.sh: hold the folder as a rightnow connect that lends does,
 * with the program's own two locks, or try to. The first words of the answer are LENDS or REFUSED.
 */
export async function oneHome(root: string, hold: boolean): Promise<number> {
  try {
    await fromHere(root, () => lockAt(join(root, "offer.lock"), async () => {
      console.log("LENDS");
      if (hold) await new Promise(() => setInterval(() => { /* until it is killed */ }, 1_000));
    }));
    return 0;
  } catch (e) {
    console.log(`REFUSED ${(e as Error).message}`);
    return 3;
  }
}
