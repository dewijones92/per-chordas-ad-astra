import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BadInput,
  decide,
  excludedBy,
  exclusionsFrom,
  nothingToReview,
  prNumbersFromEvent,
} from '../ai-review-gate-lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, '..', 'ai-review-gate.mjs');
const WORKFLOW = join(here, '..', '..', '.github', 'workflows', 'ai-review.yml');
const REPO = 'owner/repo';
const HEAD = 'a'.repeat(40);
const OLDER = 'b'.repeat(40);
const BASE = 'c'.repeat(40);
const CONTEXT = 'AI review';
const NOW = new Date('2026-12-18T10:00:00Z');

const FULL_REVIEW =
  '**Actionable comments posted: 1**\n\n<!-- actionable-findings-layout:v1 -->\n\n<details>\n<summary>Nitpick comments (1)</summary>\n</details>\n\n## Review comments\n\n...';
const REPLY =
  '<!-- coderabbit-ai-generated:v1 -->\n\n<details>\n<summary>Analysis chain</summary>\n</details>';
const COMPLETED = 'Result: Success - Review completed';

function pr({
  author = 'dewijones92',
  head = HEAD,
  headRepo = REPO,
  state = 'open',
  commits,
} = {}) {
  return {
    number: 7,
    state,
    user: { login: author },
    head: { sha: head, repo: headRepo ? { full_name: headRepo } : null },
    base: { sha: BASE },
    ...(commits === undefined ? {} : { commits }),
  };
}

function review(
  commit,
  { login = 'coderabbitai[bot]', state = 'COMMENTED', body = FULL_REVIEW } = {},
) {
  return { user: { login }, commit_id: commit, state, body };
}

function minutesAgo(minutes) {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function check({
  status = 'completed',
  conclusion = 'success',
  title = 'Finished',
  summary = COMPLETED,
  app = 'coderabbitai',
  started = 1,
  created,
} = {}) {
  return {
    id: 1,
    name: 'CodeRabbit',
    status,
    conclusion,
    app: { slug: app },
    output: { title, summary },
    started_at: started === null ? null : minutesAgo(started),
    created_at: created === undefined ? null : minutesAgo(created),
  };
}

function commitBy(login) {
  return { sha: 'd'.repeat(40), author: login ? { login } : null };
}

function judged({ pull = pr(), reviews = [], runs = [], commits = [], pendingMinutes } = {}) {
  return decide(pull, reviews, runs, commits, NOW, pendingMinutes);
}

describe('the AI review gate decides from CodeRabbit evidence on the head commit', () => {
  it('passes a full CodeRabbit review on the head', () => {
    expect(judged({ reviews: [review(HEAD)] })[0]).toBe('success');
  });

  it('does not count a CodeRabbit chat reply stamped with the head, as happened on PR 18', () => {
    const [state, description, reason] = judged({ reviews: [review(HEAD, { body: REPLY })] });
    expect(state).toBe('failure');
    expect(description).toContain('@coderabbitai review');
    expect(reason).toContain('lack its full-review markers');
  });

  it('fails a review of an older commit only', () => {
    expect(judged({ reviews: [review(OLDER)] })[0]).toBe('failure');
  });

  it('does not count a review on the head by someone else', () => {
    expect(judged({ reviews: [review(HEAD, { login: 'dewijones92' })] })[0]).toBe('failure');
  });

  it('passes a successful CodeRabbit check saying Review completed', () => {
    expect(judged({ runs: [check()] })[0]).toBe('success');
  });

  it('does not count a successful check that says nothing of a completed review', () => {
    expect(judged({ runs: [check({ summary: 'Result: Success' })] })[0]).toBe('failure');
  });

  it('never counts a skipped check, whatever its text', () => {
    expect(judged({ runs: [check({ conclusion: 'skipped' })] })[0]).toBe('failure');
  });

  it('never counts a rate-limited (neutral) check, whatever its text', () => {
    const limited = check({ conclusion: 'neutral', summary: `Review rate limited. ${COMPLETED}` });
    expect(judged({ runs: [limited] })[0]).toBe('failure');
  });

  it('does not count a check from another app', () => {
    expect(judged({ runs: [check({ app: 'someone-else' })] })[0]).toBe('failure');
  });

  it('is pending while a CodeRabbit check is running', () => {
    const running = check({ status: 'in_progress', conclusion: null, started: 5 });
    expect(judged({ runs: [running] })[0]).toBe('pending');
  });

  it('waits for an unfinished check only for its first 30 minutes, then fails', () => {
    const young = check({ status: 'in_progress', conclusion: null, started: 30 });
    const old = check({ status: 'in_progress', conclusion: null, started: 31 });
    expect(judged({ runs: [young] })[0]).toBe('pending');
    const [state, , reason] = judged({ runs: [old] });
    expect(state).toBe('failure');
    expect(reason).toContain('taken as abandoned');
  });

  it('dates a queued check from created_at, and fails one of unknown age', () => {
    const queued = check({ status: 'queued', conclusion: null, started: null, created: 2 });
    const unknown = check({ status: 'queued', conclusion: null, started: null });
    expect(judged({ runs: [queued] })[0]).toBe('pending');
    expect(judged({ runs: [unknown] })[0]).toBe('failure');
  });

  it('can be told how long to wait for an unfinished check', () => {
    const running = check({ status: 'in_progress', conclusion: null, started: 10 });
    expect(judged({ runs: [running], pendingMinutes: 5 })[0]).toBe('failure');
  });

  it('lets a finished check win over one still running', () => {
    const running = check({ status: 'in_progress', conclusion: null });
    expect(judged({ runs: [running, check()] })[0]).toBe('success');
  });

  it('exempts a Dependabot PR only when Dependabot wrote every commit and all were read', () => {
    const pull = pr({ author: 'dependabot[bot]', commits: 1 });
    expect(judged({ pull, commits: [commitBy('dependabot[bot]')] })[0]).toBe('success');
    const [carried, , why] = judged({
      pull: pr({ author: 'dependabot[bot]', commits: 2 }),
      commits: [commitBy('dependabot[bot]'), commitBy('dewijones92')],
    });
    expect(carried).toBe('failure');
    expect(why).toContain('dewijones92');
    const [unread, , whyUnread] = judged({
      pull: pr({ author: 'dependabot[bot]', commits: 300 }),
      commits: [commitBy('dependabot[bot]')],
    });
    expect(unread).toBe('failure');
    expect(whyUnread).toContain('cannot be checked');
    expect(judged({ pull: pr({ author: 'dependabot[bot]', commits: 0 }) })[0]).toBe('failure');
  });
});

describe('path filters', () => {
  const real = ['**/pnpm-lock.yaml', 'apps/web/public/piano/**'];

  it("reads only the config's ! entries", () => {
    expect(
      exclusionsFrom({ reviews: { path_filters: ['!**/pnpm-lock.yaml', 'src/**', 3] } }),
    ).toEqual(['**/pnpm-lock.yaml']);
    expect(exclusionsFrom(null)).toEqual([]);
    expect(exclusionsFrom({ reviews: { path_filters: 'nope' } })).toEqual([]);
  });

  it('matches globs the way minimatch does for the plain forms', () => {
    expect(excludedBy('pnpm-lock.yaml', real)).toBe('**/pnpm-lock.yaml');
    expect(excludedBy('apps/web/pnpm-lock.yaml', real)).toBe('**/pnpm-lock.yaml');
    expect(excludedBy('apps/web/public/piano/C4.mp3', real)).toBe('apps/web/public/piano/**');
    expect(excludedBy('apps/web/public/piano.json', real)).toBeNull();
    expect(excludedBy('a/b.ts', ['*.ts'])).toBeNull();
    expect(excludedBy('b.ts', ['*.ts'])).toBe('*.ts');
    expect(excludedBy('ab.ts', ['a?.ts'])).toBe('a?.ts');
    expect(excludedBy('a.b', ['a.c'])).toBeNull();
  });

  it('passes a PR whose every file is filtered out, and no other', () => {
    expect(nothingToReview(['pnpm-lock.yaml'], real, 'src')[0]).toBe(true);
    expect(nothingToReview(['pnpm-lock.yaml', 'apps/web/src/a.ts'], real, 'src')[0]).toBe(false);
    expect(nothingToReview([], real, 'src')[0]).toBe(false);
    expect(nothingToReview(Array(1000).fill('pnpm-lock.yaml'), real, 'src')[0]).toBe(false);
  });
});

describe('which pull requests an event judges', () => {
  it('judges the PR of a pull_request or review event', () => {
    expect(prNumbersFromEvent('pull_request', { pull_request: { number: 7 } }, '').numbers).toEqual(
      [7],
    );
    expect(
      prNumbersFromEvent('pull_request_review', { pull_request: { number: 7 } }, '').numbers,
    ).toEqual([7]);
  });

  it('judges the PRs a CodeRabbit check run names, and ignores other apps', () => {
    const named = { check_run: { app: { slug: 'coderabbitai' }, pull_requests: [{ number: 7 }] } };
    expect(prNumbersFromEvent('check_run', named, '').numbers).toEqual([7]);
    const other = {
      check_run: { app: { slug: 'github-actions' }, pull_requests: [{ number: 7 }] },
    };
    expect(prNumbersFromEvent('check_run', other, '').numbers).toEqual([]);
    const unnamed = {
      check_run: { app: { slug: 'coderabbitai' }, head_sha: HEAD, pull_requests: [] },
    };
    expect(prNumbersFromEvent('check_run', unnamed, '').lookupHead).toBe(HEAD);
  });

  it('takes a dispatched PR number only when written plainly', () => {
    expect(prNumbersFromEvent('workflow_dispatch', {}, '7').numbers).toEqual([7]);
    expect(prNumbersFromEvent('workflow_dispatch', {}, '').numbers).toEqual([]);
    for (const odd of ['007', '+7', ' 7', '7.0', '٧'])
      expect(() => prNumbersFromEvent('workflow_dispatch', {}, odd)).toThrow(BadInput);
  });
});

function fakeTools(routes, yqJson) {
  const dir = mkdtempSync(join(tmpdir(), 'ai-review-'));
  writeFileSync(join(dir, 'routes.json'), JSON.stringify(routes));
  writeFileSync(
    join(dir, 'gh'),
    `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const here = path.dirname(fs.realpathSync(process.argv[1]));
const args = process.argv.slice(2);
fs.appendFileSync(path.join(here, 'calls.jsonl'), JSON.stringify(args) + '\\n');
const method = args[args.indexOf('-X') + 1];
const target = args[args.indexOf('-X') + 2];
const routes = JSON.parse(fs.readFileSync(path.join(here, 'routes.json'), 'utf8'));
const key = target in routes ? target : target.split('?')[0];
if (method === 'POST') {
  if (routes['POST ' + key] === 'fail') { process.stderr.write('HTTP 403: Resource not accessible by integration\\n'); process.exit(1); }
  process.stdout.write('{}');
  process.exit(0);
}
if (!(key in routes)) { process.stderr.write('HTTP 404: Not Found (' + key + ')\\n'); process.exit(1); }
process.stdout.write(JSON.stringify(routes[key]));
`,
  );
  writeFileSync(
    join(dir, 'yq'),
    `#!${process.execPath}
process.stdout.write(${JSON.stringify(JSON.stringify(yqJson ?? null))});
`,
  );
  chmodSync(join(dir, 'gh'), 0o755);
  chmodSync(join(dir, 'yq'), 0o755);
  return dir;
}

function runGate({ routes, yqJson, eventName = 'pull_request', event, env = {} }) {
  const dir = fakeTools(routes, yqJson);
  const eventFile = join(dir, 'event.json');
  writeFileSync(
    eventFile,
    JSON.stringify(event ?? { action: 'synchronize', pull_request: { number: 7 } }),
  );
  const base = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GITHUB_')),
  );
  let code = 0;
  let stdout = '';
  try {
    stdout = execFileSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      env: {
        ...base,
        PATH: `${dir}:${process.env['PATH'] ?? ''}`,
        GITHUB_REPOSITORY: REPO,
        GITHUB_EVENT_NAME: eventName,
        GITHUB_EVENT_PATH: eventFile,
        GITHUB_RUN_ID: '99',
        COMMIT_STATUS_CONTEXT: CONTEXT,
        ...env,
      },
    });
  } catch (error) {
    code = error.status;
    stdout = String(error.stdout);
  }
  const callsFile = join(dir, 'calls.jsonl');
  const calls = existsSync(callsFile)
    ? readFileSync(callsFile, 'utf8')
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l))
    : [];
  const posts = calls
    .filter((c) => c.includes('POST'))
    .map((c) => ({
      path: c.find((a) => a.startsWith('repos/')),
      ...Object.fromEntries(
        c.flatMap((a, i) => (c[i - 1] === '-f' ? [a.split(/=(.*)/s).slice(0, 2)] : [])),
      ),
    }));
  return { code, stdout, calls, posts };
}

function routesFor({
  pull = pr(),
  reviews = [],
  runs = [],
  files = ['apps/web/src/a.ts'],
  config = true,
} = {}) {
  return {
    [`repos/${REPO}/pulls/7`]: pull,
    [`repos/${REPO}/pulls/7/reviews`]: reviews,
    [`repos/${REPO}/commits/${pull.head.sha}/check-runs`]: { check_runs: runs },
    [`repos/${REPO}/pulls/7/commits`]: [commitBy('dependabot[bot]')],
    [`repos/${REPO}/pulls/7/files`]: files.map((filename) => ({ filename })),
    [`repos/${REPO}/commits/${pull.head.sha}/pulls`]: [
      { number: 7, state: 'open', head: { sha: pull.head.sha } },
    ],
    ...(config
      ? { [`repos/${REPO}/contents/.coderabbit.yaml?ref=${BASE}`]: { content: 'cmV2aWV3czoge30K' } }
      : {}),
  };
}

const CONFIG_JSON = { reviews: { path_filters: ['!**/pnpm-lock.yaml'] } };

describe('the gate script posts the AI review status', () => {
  it('posts success on the head with the context the ruleset requires', () => {
    const { code, posts } = runGate({ routes: routesFor({ reviews: [review(HEAD)] }) });
    expect(code).toBe(0);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      path: `repos/${REPO}/statuses/${HEAD}`,
      state: 'success',
      context: CONTEXT,
      target_url: `https://github.com/${REPO}/actions/runs/99`,
    });
    expect(posts[0].description.length).toBeLessThanOrEqual(140);
  });

  it('posts failure saying what to do when nothing counts', () => {
    const { posts } = runGate({ routes: routesFor(), yqJson: CONFIG_JSON });
    expect(posts[0]).toMatchObject({ state: 'failure' });
    expect(posts[0].description).toContain('@coderabbitai review');
  });

  it("passes a PR whose every file is filtered by the BASE commit's config", () => {
    const { posts, calls } = runGate({
      routes: routesFor({ files: ['pnpm-lock.yaml'] }),
      yqJson: CONFIG_JSON,
    });
    expect(posts[0]).toMatchObject({ state: 'success' });
    expect(
      calls.some((c) => c.includes(`repos/${REPO}/contents/.coderabbit.yaml?ref=${BASE}`)),
    ).toBe(true);
  });

  it('filters nothing when the base has no config', () => {
    const { posts } = runGate({
      routes: routesFor({ files: ['pnpm-lock.yaml'], config: false }),
    });
    expect(posts[0]).toMatchObject({ state: 'failure' });
  });

  it('reads an API answer bigger than 1 MiB, such as a large PR file list with its patches', () => {
    const routes = routesFor({ files: ['pnpm-lock.yaml'] });
    routes[`repos/${REPO}/pulls/7/files`] = [
      { filename: 'pnpm-lock.yaml', patch: 'x'.repeat(2 * 1024 * 1024) },
    ];
    const { code, posts } = runGate({ routes, yqJson: CONFIG_JSON });
    expect(code).toBe(0);
    expect(posts[0]).toMatchObject({ state: 'success' });
  });

  it('still judges the other PRs a check run names when one of them fails, then fails the job', () => {
    const other = { ...pr({ head: OLDER }), number: 8 };
    const routes = {
      ...routesFor({ reviews: [review(HEAD)] }),
      [`repos/${REPO}/pulls/8`]: other,
      [`repos/${REPO}/pulls/8/reviews`]: [review(OLDER)],
      [`repos/${REPO}/commits/${OLDER}/check-runs`]: { check_runs: [] },
      [`repos/${REPO}/commits/${OLDER}/pulls`]: [
        { number: 8, state: 'open', head: { sha: OLDER } },
      ],
    };
    delete routes[`repos/${REPO}/pulls/7/reviews`];
    const { code, posts, stdout } = runGate({
      routes,
      eventName: 'check_run',
      event: {
        action: 'completed',
        check_run: { ...check(), pull_requests: [{ number: 7 }, { number: 8 }] },
      },
    });
    expect(code).toBe(1);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ path: `repos/${REPO}/statuses/${OLDER}`, state: 'success' });
    expect(stdout).toContain('PR #7');
  });

  function sharedHead() {
    return {
      ...routesFor({ reviews: [review(HEAD)] }),
      [`repos/${REPO}/pulls/8`]: { ...pr(), number: 8 },
      [`repos/${REPO}/pulls/8/reviews`]: [],
      [`repos/${REPO}/pulls/8/files`]: [{ filename: 'apps/web/src/b.ts' }],
      [`repos/${REPO}/commits/${HEAD}/pulls`]: [
        { number: 7, state: 'open', head: { sha: HEAD } },
        { number: 8, state: 'open', head: { sha: HEAD } },
      ],
    };
  }

  it('posts one status per head commit, the same whatever order the PRs on it are named in', () => {
    for (const order of [
      [7, 8],
      [8, 7],
    ]) {
      const { code, posts, stdout } = runGate({
        routes: sharedHead(),
        yqJson: CONFIG_JSON,
        eventName: 'check_run',
        event: {
          action: 'completed',
          check_run: { ...check(), pull_requests: order.map((number) => ({ number })) },
        },
      });
      expect(code).toBe(0);
      expect(posts).toHaveLength(1);
      expect(posts[0]).toMatchObject({ path: `repos/${REPO}/statuses/${HEAD}`, state: 'success' });
      expect(stdout).toContain('#7=success, #8=failure');
    }
  });

  it('weighs the other open PRs on the head when one PR is judged', () => {
    const { posts } = runGate({
      routes: sharedHead(),
      yqJson: CONFIG_JSON,
      event: { action: 'synchronize', pull_request: { number: 8 } },
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ state: 'success' });
  });

  it('posts nothing on a head when one of its open PRs could not be judged', () => {
    const routes = sharedHead();
    delete routes[`repos/${REPO}/pulls/8/reviews`];
    const { code, posts, stdout } = runGate({ routes, yqJson: CONFIG_JSON });
    expect(code).toBe(1);
    expect(posts).toEqual([]);
    expect(stdout).toContain('not every open PR on it could be judged');
  });

  it('reads commits only for a Dependabot PR', () => {
    const { calls } = runGate({ routes: routesFor({ reviews: [review(HEAD)] }) });
    expect(calls.some((c) => c.some((a) => a.includes('/commits?')))).toBe(false);
    const dependabot = runGate({
      routes: routesFor({ pull: pr({ author: 'dependabot[bot]', commits: 1 }) }),
    });
    expect(dependabot.posts[0]).toMatchObject({ state: 'success' });
  });

  it('judges the PR a CodeRabbit check run names, giving a real pending when it is created', () => {
    const running = {
      ...check({ status: 'in_progress', conclusion: null }),
      started_at: new Date().toISOString(),
    };
    const { posts } = runGate({
      routes: routesFor({ runs: [running] }),
      eventName: 'check_run',
      event: { action: 'created', check_run: { ...running, pull_requests: [{ number: 7 }] } },
    });
    expect(posts[0]).toMatchObject({ state: 'pending' });
  });

  it('finds the PRs by head commit when a CodeRabbit check run names none', () => {
    const routes = {
      ...routesFor({ runs: [check()] }),
      [`repos/${REPO}/commits/${HEAD}/pulls`]: [
        { number: 7, state: 'open', head: { sha: HEAD } },
        { number: 8, state: 'closed', head: { sha: HEAD } },
      ],
    };
    const { posts } = runGate({
      routes,
      eventName: 'check_run',
      event: { action: 'completed', check_run: { ...check(), head_sha: HEAD, pull_requests: [] } },
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ state: 'success' });
  });

  it('stops a dispatch whose number is not written plainly before reading or posting anything', () => {
    const { code, calls } = runGate({
      routes: routesFor(),
      eventName: 'workflow_dispatch',
      event: {},
      env: { PR_NUMBER: '007' },
    });
    expect(code).toBe(2);
    expect(calls).toEqual([]);
  });

  it('judges the PR a dispatch names', () => {
    const { posts } = runGate({
      routes: routesFor({ reviews: [review(HEAD)] }),
      eventName: 'workflow_dispatch',
      event: {},
      env: { PR_NUMBER: '7' },
    });
    expect(posts[0]).toMatchObject({ state: 'success' });
  });

  it('posts nothing for a fork or a closed PR, and says why', () => {
    const fork = runGate({
      routes: routesFor({ pull: pr({ headRepo: 'someone/fork' }) }),
      yqJson: CONFIG_JSON,
    });
    expect(fork.posts).toEqual([]);
    expect(fork.stdout).toContain('comes from a fork');
    const closed = runGate({ routes: routesFor({ pull: pr({ state: 'closed' }) }) });
    expect(closed.posts).toEqual([]);
    expect(closed.stdout).toContain('no status set');
  });

  it('fails the job when an API call or the status post fails', () => {
    const missing = routesFor();
    delete missing[`repos/${REPO}/pulls/7/reviews`];
    expect(runGate({ routes: missing }).code).toBe(1);
    const refused = {
      ...routesFor({ reviews: [review(HEAD)] }),
      [`POST repos/${REPO}/statuses/${HEAD}`]: 'fail',
    };
    expect(runGate({ routes: refused }).code).toBe(1);
  });

  it('says what it needs when run without the context, and rejects a bad pending limit', () => {
    expect(runGate({ routes: routesFor(), env: { COMMIT_STATUS_CONTEXT: '' } }).code).toBe(2);
    expect(runGate({ routes: routesFor(), env: { AI_REVIEW_PENDING_MINUTES: 'soon' } }).code).toBe(
      2,
    );
  });

  it('runs in a workflow job named apart from the status it posts', () => {
    const workflow = readFileSync(WORKFLOW, 'utf8');
    expect(workflow).toContain(`COMMIT_STATUS_CONTEXT: ${CONTEXT}`);
    expect(workflow).toContain('name: Set the AI review status');
    expect(workflow).not.toMatch(/^ +name: AI review$/m);
    expect(workflow).toContain('statuses: write');
    expect(workflow).toContain('types: [created, completed]');
  });
});
