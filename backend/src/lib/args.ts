// Options of `plan` and `run`.

/** `[--new] [--topic "<topic>"]`: the run id, and the owner's topic saved on a run that hasn't picked one yet. */
export function parseRunArgs(args: string[]): { fresh: boolean; topic?: string } {
  const out: { fresh: boolean; topic?: string } = { fresh: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--new") out.fresh = true;
    else if (a === "--topic" && args[i + 1]?.trim()) out.topic = args[++i]!.trim();
    else throw new Error(`Unknown option "${a}": use --new and --topic "<topic>"`);
  }
  return out;
}
