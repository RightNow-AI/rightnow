import { event, type Io, type Result } from "../core/output.ts";
import { withProfilePathChecks } from "../auth/store.ts";
import { withProfile, type ProfileContext } from "./context.ts";

/** The shell owns selection. A tool can neither select another profile nor
 * make its local name part of the command, progress or continuation. */
export function runWithProfile(profile: ProfileContext | undefined, io: Io, run: () => Promise<Result>): Promise<Result> {
  return withProfile(profile, () => {
    if (profile?.tokenOverride) {
      if (io.json) event(io, { event: "token_from_env", token_from_env: true });
      else io.err("RIGHTNOW_TOKEN takes precedence over the selected profile's saved sign-in.");
    }
    return profile && !profile.tokenOverride ? withProfilePathChecks(run) : run();
  });
}
