/**
 * Whether this computer gives its GPUs to jobs: a job's own number stands in the environment, or the program that starts
 * a job is here. There the GPU is in another place than the shell that somebody typed in, and a job is the way to it.
 */
export const onCluster = (env: Record<string, string | undefined>): boolean =>
  ["SLURM_JOB_ID", "PBS_JOBID", "LSB_JOBID"].some(name => !!env[name]) || ["sbatch", "qsub", "bsub"].some(name => Bun.which(name, { PATH: env.PATH ?? "" }) !== null);
