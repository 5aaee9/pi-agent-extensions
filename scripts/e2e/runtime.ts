import { spawn } from "node:child_process";

const MAX_OUTPUT = 8_000;
const MAX_BUFFER = MAX_OUTPUT * 4;

interface CommandResult {
  readonly command: string;
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export class CommandOptions {
  readonly cwd: string;
  readonly env: Readonly<NodeJS.ProcessEnv> | undefined;
  readonly timeoutMs: number;
  readonly input: string | undefined;
  constructor(cwd: string, timeoutMs: number, env?: Readonly<NodeJS.ProcessEnv>, input?: string) {
    this.cwd = cwd;
    this.timeoutMs = timeoutMs;
    this.env = env;
    this.input = input;
  }
}

export function shorten(value: string): string {
  if (value.length <= MAX_OUTPUT) return value;
  const half = Math.floor(MAX_OUTPUT / 2);
  return `${value.slice(0, half)}\n... output truncated ...\n${value.slice(-half)}`;
}

function formatCommand(executable: string, args: readonly string[]): string {
  return [executable, ...args].map((part) => JSON.stringify(part)).join(" ");
}

function killProcessGroup(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Process group already exited.
  }
}

function appendBounded(current: string, chunk: string): string {
  if (current.length >= MAX_BUFFER) return current;
  return current + chunk.slice(0, MAX_BUFFER - current.length);
}

export async function runCommand(
  executable: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<CommandResult> {
  const command = formatCommand(executable, args);
  const { promise, resolve } = Promise.withResolvers<CommandResult>();
  const child = spawn(executable, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    detached: true,
  });
  let stdout = "";
  let stderr = "";
  let timedOut = false;
  let spawnError: string | undefined;
  let settled = false;
  const timer = setTimeout(() => {
    timedOut = true;
    killProcessGroup(child.pid);
  }, options.timeoutMs);
  const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    killProcessGroup(child.pid);
    resolve({ command, code, signal, stdout, stderr: spawnError ?? stderr, timedOut });
  };
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    stdout = appendBounded(stdout, chunk);
  });
  child.stderr?.on("data", (chunk: string) => {
    stderr = appendBounded(stderr, chunk);
  });
  child.once("error", (error: Readonly<Error>) => {
    spawnError = error.message;
    finish(null, null);
  });
  child.once("close", finish);
  if (options.input !== undefined && child.stdin !== null) child.stdin.end(options.input);
  const result = await promise;
  return result;
}

export async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;
  const runNext = async (): Promise<void> => {
    const index = next;
    next += 1;
    if (index >= items.length) return;
    const item = items[index];
    if (item !== undefined) {
      results[index] = await worker(item);
    }
    return runNext();
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runNext));
  return results;
}

export function commandFailure(result: CommandResult): string {
  const status = result.timedOut
    ? "timed out"
    : `exited ${result.code === null ? "without a code" : String(result.code)}${result.signal ? ` (${result.signal})` : ""}`;
  return `${result.command} ${status}\nstdout:\n${shorten(result.stdout)}\nstderr:\n${shorten(result.stderr)}`;
}
