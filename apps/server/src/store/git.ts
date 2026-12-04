import { execFile } from 'node:child_process';

export interface GitResult {
  stdout: string;
  stderr: string;
}

export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(`git ${args.join(' ')} failed (exit ${String(exitCode)}): ${stderr.trim()}`);
    this.name = 'GitError';
  }
}

export interface GitOptions {
  cwd: string;
  authorName: string;
  authorEmail: string;
  sshKeyFile?: string;
  knownHostsFile?: string;
  timeoutMs?: number;
  pushTimeoutMs?: number;
}

export const DEFAULT_TIMEOUT_MS = 120_000;
export const DEFAULT_PUSH_TIMEOUT_MS = 900_000;

export type Git = (args: readonly string[]) => Promise<GitResult>;

export function createGit(opts: GitOptions): Git {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_NAME: opts.authorName,
    GIT_AUTHOR_EMAIL: opts.authorEmail,
    GIT_COMMITTER_NAME: opts.authorName,
    GIT_COMMITTER_EMAIL: opts.authorEmail,
    GIT_TERMINAL_PROMPT: '0',
  };
  if (opts.sshKeyFile) {
    const knownHosts = opts.knownHostsFile
      ? `-o UserKnownHostsFile=${opts.knownHostsFile} -o StrictHostKeyChecking=yes`
      : '-o StrictHostKeyChecking=yes';
    env['GIT_SSH_COMMAND'] =
      `ssh -i ${opts.sshKeyFile} -o IdentitiesOnly=yes -o BatchMode=yes -o CheckHostIP=no ${knownHosts}`;
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pushTimeoutMs = opts.pushTimeoutMs ?? DEFAULT_PUSH_TIMEOUT_MS;
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(
        'git',
        [
          '-c',
          'core.quotePath=false',
          '-c',
          'color.ui=never',
          '-c',
          'core.bigFileThreshold=4m',
          ...args,
        ],
        {
          cwd: opts.cwd,
          env,
          timeout: args[0] === 'push' ? pushTimeoutMs : timeoutMs,
          maxBuffer: 16 * 1024 * 1024,
        },
        (error, stdout, stderr) => {
          if (error) {
            const code = typeof error.code === 'number' ? error.code : null;
            reject(new GitError(args, code, stderr || error.message));
            return;
          }
          resolve({ stdout, stderr });
        },
      );
    });
}
