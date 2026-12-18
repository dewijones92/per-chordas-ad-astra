import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  BadInput,
  CODERABBIT_CHECK,
  CONFIG,
  DEPENDABOT_LOGIN,
  MAX_DESCRIPTION,
  MAX_PAGES,
  PAGE,
  PENDING_MINUTES,
  byCodeRabbit,
  combine,
  decide,
  exclusionsFrom,
  nothingToReview,
  prNumbersFromEvent,
  short,
} from './ai-review-gate-lib.mjs';

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

class ApiFailed extends Error {}

function log(message) {
  console.info(`dewidebug ai-review: ${message}`);
}

function run(command, args, input) {
  try {
    return {
      ok: true,
      out: execFileSync(command, args, {
        encoding: 'utf8',
        input,
        maxBuffer: MAX_OUTPUT_BYTES,
        stdio: ['pipe', 'pipe', 'pipe'],
      }),
    };
  } catch (error) {
    return { ok: false, out: String(error.stderr ?? error.message) };
  }
}

function ghApi(path, { method = 'GET', fields = [], missingOk = false } = {}) {
  const args = ['api', '-X', method, path, ...fields.flatMap((f) => ['-f', f])];
  const result = run('gh', args);
  if (!result.ok) {
    if (missingOk && result.out.includes('404')) return null;
    throw new ApiFailed(`gh api -X ${method} ${path} failed: ${result.out.trim().slice(0, 300)}`);
  }
  try {
    return JSON.parse(result.out || 'null');
  } catch (error) {
    throw new ApiFailed(
      `gh api -X ${method} ${path} answered something that is not JSON (${error.message})`,
    );
  }
}

function ghPages(path) {
  const items = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const joiner = path.includes('?') ? '&' : '?';
    const batch = ghApi(`${path}${joiner}per_page=${String(PAGE)}&page=${String(page)}`) ?? [];
    items.push(...batch);
    if (batch.length < PAGE) break;
  }
  return items;
}

function baseExclusions(repo, base) {
  const found = ghApi(`repos/${repo}/contents/${CONFIG}?ref=${base}`, { missingOk: true });
  if (!found) return [[], `no ${CONFIG} at base ${short(base)}`];
  const yaml = Buffer.from(found.content ?? '', 'base64').toString('utf8');
  const parsed = run('yq', ['-o=json', '.'], yaml);
  if (!parsed.ok)
    return [[], `${CONFIG} at base ${short(base)} could not be read (${parsed.out.trim()})`];
  let config;
  try {
    config = JSON.parse(parsed.out || 'null');
  } catch (error) {
    return [[], `${CONFIG} at base ${short(base)} could not be read (${error.message})`];
  }
  const exclusions = exclusionsFrom(config);
  return [
    exclusions,
    `${CONFIG} at base ${short(base)}: ${String(exclusions.length)} exclusion(s) ${JSON.stringify(exclusions)}`,
  ];
}

function assess(repo, number, context, pendingMinutes) {
  const pr = ghApi(`repos/${repo}/pulls/${String(number)}`);
  const head = pr.head.sha;
  const headRepo = pr.head.repo?.full_name ?? '(deleted)';
  const author = pr.user?.login ?? '';
  if (pr.state !== 'open') {
    log(`PR #${String(number)} is ${String(pr.state)}; no status set`);
    return null;
  }
  const reviews = ghPages(`repos/${repo}/pulls/${String(number)}/reviews`);
  const checks =
    ghApi(
      `repos/${repo}/commits/${head}/check-runs?check_name=${CODERABBIT_CHECK}&per_page=${String(PAGE)}`,
    ) ?? {};
  const runs = checks.check_runs ?? [];
  const commits =
    author === DEPENDABOT_LOGIN ? ghPages(`repos/${repo}/pulls/${String(number)}/commits`) : [];
  let [state, description, reason] = decide(pr, reviews, runs, commits, new Date(), pendingMinutes);
  if (state === 'failure') {
    const [exclusions, source] = baseExclusions(repo, pr.base.sha);
    const files = ghPages(`repos/${repo}/pulls/${String(number)}/files`).map(
      (f) => f.filename ?? '',
    );
    const [skipped, why] = nothingToReview(files, exclusions, source);
    log(
      `PR #${String(number)} files against CodeRabbit's path filters: nothing-to-review=${String(skipped)} (${why})`,
    );
    if (skipped) {
      state = 'success';
      reason = `${why}; CodeRabbit says 'No files to review' for such a PR`;
      description = `Nothing for CodeRabbit to review in ${short(head)}: every changed file is filtered out`;
    }
  }
  const theirs = byCodeRabbit(reviews);
  const onCommits = [...new Set(theirs.map((r) => short(r.commit_id)))].sort().join(', ');
  log(
    `PR #${String(number)} head=${head} author=${author} head-repo=${headRepo} coderabbit-reviews=${String(theirs.length)} (on commits ${onCommits}) coderabbit-check-runs=${String(runs.length)} -> ${context}=${state} (${reason})`,
  );
  return { number, head, headRepo, state, description, reason };
}

function openPrsOn(repo, head) {
  return (ghApi(`repos/${repo}/commits/${head}/pulls`) ?? [])
    .filter((p) => p.state === 'open' && p.head?.sha === head)
    .map((p) => p.number);
}

function settle(repo, head, assessments, context, targetUrl) {
  const fork = assessments.find((a) => a.headRepo !== repo);
  if (fork) {
    log(
      `PR #${String(fork.number)} comes from a fork (${fork.headRepo}): this run's token cannot post statuses, so ${context} is not set on ${short(head)} and the PR cannot pass until Dewi relaxes the ruleset (ADR 0052)`,
    );
    return;
  }
  const combined = combine(assessments);
  const description = combined.description.slice(0, MAX_DESCRIPTION);
  const state = combined.state;
  log(`${short(head)}: ${context}=${state} (${combined.reason})`);
  ghApi(`repos/${repo}/statuses/${head}`, {
    method: 'POST',
    fields: [
      `state=${state}`,
      `context=${context}`,
      `description=${description}`,
      `target_url=${targetUrl}`,
    ],
  });
  log(`posted ${context}=${state} on ${short(head)}: ${description}`);
}

function main() {
  const repo = process.env['GITHUB_REPOSITORY'] ?? '';
  const context = process.env['COMMIT_STATUS_CONTEXT'] ?? '';
  const eventName = process.env['GITHUB_EVENT_NAME'] ?? '';
  const eventPath = process.env['GITHUB_EVENT_PATH'] ?? '';
  if (!repo || !context || !eventName || !eventPath) {
    log('needs GITHUB_REPOSITORY, COMMIT_STATUS_CONTEXT, GITHUB_EVENT_NAME and GITHUB_EVENT_PATH');
    return 2;
  }
  const pendingText =
    (process.env['AI_REVIEW_PENDING_MINUTES'] ?? '').trim() || String(PENDING_MINUTES);
  if (!/^[0-9]{1,6}$/.test(pendingText)) {
    log(`AI_REVIEW_PENDING_MINUTES is '${pendingText}', not a whole number of minutes`);
    return 2;
  }
  const pendingMinutes = Number(pendingText);
  const event = JSON.parse(readFileSync(eventPath, 'utf8'));
  const server = process.env['GITHUB_SERVER_URL'] ?? 'https://github.com';
  const targetUrl = `${server}/${repo}/actions/runs/${process.env['GITHUB_RUN_ID'] ?? ''}`;
  log(
    `event=${eventName} action=${String(event.action)} repo=${repo} context='${context}' pending-for-at-most=${String(pendingMinutes)}min`,
  );
  try {
    const found = prNumbersFromEvent(eventName, event, process.env['PR_NUMBER'] ?? '');
    if (found.note) log(found.note);
    let numbers = found.numbers;
    if (found.lookupHead) {
      numbers = (ghApi(`repos/${repo}/commits/${found.lookupHead}/pulls`) ?? [])
        .filter((p) => p.state === 'open')
        .map((p) => p.number);
      log(
        `CodeRabbit check run on ${short(found.lookupHead)} names no PR; by its head commit: open PRs ${JSON.stringify(numbers)}`,
      );
    }
    const failed = [];
    const known = new Map();
    const attempt = (what, work) => {
      try {
        return work();
      } catch (error) {
        if (!(error instanceof ApiFailed)) throw error;
        log(`${what}: an API call failed, so its status may be missing or stale: ${error.message}`);
        failed.push(what);
        return undefined;
      }
    };
    const assessOnce = (number) => {
      if (!known.has(number))
        known.set(
          number,
          attempt(`PR #${String(number)}`, () => assess(repo, number, context, pendingMinutes)),
        );
      return known.get(number);
    };
    const heads = [
      ...new Set(
        numbers
          .map(assessOnce)
          .filter(Boolean)
          .map((a) => a.head),
      ),
    ];
    for (const head of heads) {
      const others = attempt(`open PRs on ${short(head)}`, () => openPrsOn(repo, head));
      if (others === undefined) continue;
      const named = numbers.filter((n) => known.get(n)?.head === head);
      const results = [...new Set([...named, ...others])].map(assessOnce);
      if (results.includes(undefined)) {
        log(`${short(head)}: not every open PR on it could be judged, so no status is posted`);
        continue;
      }
      const onHead = results.filter((a) => a !== null && a.head === head);
      attempt(`status on ${short(head)}`, () => settle(repo, head, onHead, context, targetUrl));
    }
    if (failed.length > 0) {
      log(
        `${String(failed.length)} step(s) failed (${failed.join('; ')}); dispatch the affected PRs again once the API answers`,
      );
      return 1;
    }
  } catch (error) {
    if (error instanceof BadInput) {
      log(error.message);
      return 2;
    }
    if (error instanceof ApiFailed) {
      log(`an API call failed, so the status may be missing or stale: ${error.message}`);
      return 1;
    }
    throw error;
  }
  return 0;
}

process.exit(main());
