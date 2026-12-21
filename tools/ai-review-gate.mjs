import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  BadInput,
  CODERABBIT_CHECK,
  CONFIG,
  DEPENDABOT_LOGIN,
  JUDGE_ATTEMPTS,
  JUDGING,
  MAX_DESCRIPTION,
  MAX_PAGES,
  PAGE,
  PENDING_MINUTES,
  byCodeRabbit,
  decide,
  eventHead,
  exclusionsFrom,
  notExemptBecauseShared,
  nothingToReview,
  peersOnHead,
  prNumbersFromEvent,
  short,
} from './ai-review-gate-lib.mjs';

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

class ApiFailed extends Error {}

class ExemptionNotWithdrawn extends Error {}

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

function ghPages(path, maxPages = MAX_PAGES) {
  const items = [];
  for (let page = 1; maxPages === null || page <= maxPages; page++) {
    const joiner = path.includes('?') ? '&' : '?';
    const batch = ghApi(`${path}${joiner}per_page=${String(PAGE)}&page=${String(page)}`) ?? [];
    items.push(...batch);
    if (batch.length < PAGE) break;
  }
  return items;
}

function othersOnHead(repo, number, head) {
  return peersOnHead(ghPages(`repos/${repo}/pulls?state=open`, null), number, head);
}

function postStatus(repo, head, state, context, description, targetUrl) {
  const shown = description.slice(0, MAX_DESCRIPTION);
  ghApi(`repos/${repo}/statuses/${head}`, {
    method: 'POST',
    fields: [
      `state=${state}`,
      `context=${context}`,
      `description=${shown}`,
      `target_url=${targetUrl}`,
    ],
  });
  log(`posted ${context}=${state} on ${short(head)}: ${shown}`);
}

function postJudging(repo, head, context, targetUrl) {
  postStatus(repo, head, 'pending', context, `${JUDGING} ${short(head)}`, targetUrl);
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

function judge(repo, number, context, targetUrl, pendingMinutes, hintedHead, recovering) {
  if (hintedHead) postJudging(repo, hintedHead, context, targetUrl);
  const pr = ghApi(`repos/${repo}/pulls/${String(number)}`);
  const head = pr.head.sha;
  const headRepo = pr.head.repo?.full_name ?? '(deleted)';
  const author = pr.user?.login ?? '';
  if (pr.state === 'open' && head !== hintedHead && headRepo === repo)
    postJudging(repo, head, context, targetUrl);
  let stranded = [];
  if (hintedHead && (head !== hintedHead || pr.state !== 'open')) {
    stranded = othersOnHead(repo, number, hintedHead);
    log(
      `PR #${String(number)} is no longer open at ${short(hintedHead)} (head ${short(head)}, ${String(pr.state)}), which this run marked pending; open PR(s) ${JSON.stringify(stranded)} on ${short(hintedHead)} are judged again`,
    );
  }
  if (pr.state !== 'open') {
    log(`PR #${String(number)} is ${String(pr.state)}; no status set`);
    return { settled: true, stranded };
  }
  const base = pr.base.sha;
  const reviews = ghPages(`repos/${repo}/pulls/${String(number)}/reviews`, null);
  const checks =
    ghApi(
      `repos/${repo}/commits/${head}/check-runs?check_name=${CODERABBIT_CHECK}&per_page=${String(PAGE)}`,
    ) ?? {};
  const runs = checks.check_runs ?? [];
  let commits = [];
  let shared = null;
  if (author === DEPENDABOT_LOGIN) {
    commits = ghPages(`repos/${repo}/pulls/${String(number)}/commits`);
    shared = othersOnHead(repo, number, head);
  }
  const now = new Date();
  let [state, description, reason] = decide(
    pr,
    reviews,
    runs,
    commits,
    now,
    pendingMinutes,
    shared ?? [],
  );
  const unexempted = decide(pr, reviews, runs, [], now, pendingMinutes);
  let exempted = state === 'success' && unexempted[0] !== 'success';
  if (state === 'failure') {
    const [exclusions, source] = baseExclusions(repo, base);
    const files = ghPages(`repos/${repo}/pulls/${String(number)}/files`);
    const [skipped, why] = nothingToReview(files, exclusions, source);
    log(
      `PR #${String(number)} files against CodeRabbit's path filters: nothing-to-review=${String(skipped)} (${why})`,
    );
    if (skipped) {
      shared ??= othersOnHead(repo, number, head);
      if (shared.length > 0) {
        reason = `${reason}; every changed file is filtered out, but ${notExemptBecauseShared(shared)}`;
      } else {
        state = 'success';
        reason = `${why}; CodeRabbit says 'No files to review' for such a PR`;
        description = `Nothing for CodeRabbit to review in ${short(head)}: every changed file is filtered out`;
        exempted = true;
      }
    }
  }
  const theirs = byCodeRabbit(reviews);
  const onCommits = [...new Set(theirs.map((r) => short(r.commit_id)))].sort().join(', ');
  log(
    `PR #${String(number)} head=${head} author=${author} head-repo=${headRepo} coderabbit-reviews=${String(theirs.length)} (on commits ${onCommits}) coderabbit-check-runs=${String(runs.length)} -> ${context}=${state} (${reason})`,
  );
  if (headRepo !== repo) {
    log(
      `PR #${String(number)} comes from a fork (${headRepo}): this run's token cannot post statuses, so ${context} is not set and the PR cannot pass until Dewi relaxes the ruleset (ADR 0052)`,
    );
    return { settled: true, stranded };
  }
  const again = ghApi(`repos/${repo}/pulls/${String(number)}`);
  const headNow = again.head.sha;
  const baseNow = again.base.sha;
  if (headNow !== head || baseNow !== base) {
    log(
      `PR #${String(number)} moved while it was judged (head ${short(head)} -> ${short(headNow)}, base ${short(base)} -> ${short(baseNow)}), so what was read may mix revisions: ${context}=${state} is not posted and ${short(head)} keeps its pending`,
    );
    const headRepoNow = again.head.repo?.full_name ?? '(deleted)';
    if (again.state === 'open' && headNow !== head && headRepoNow === repo)
      postJudging(repo, headNow, context, targetUrl);
    if (hintedHead && head === hintedHead && (headNow !== hintedHead || again.state !== 'open')) {
      stranded = othersOnHead(repo, number, hintedHead);
      log(
        `PR #${String(number)} left ${short(hintedHead)} by its final read (head ${short(headNow)}, ${String(again.state)}), which this run marked pending; open PR(s) ${JSON.stringify(stranded)} on ${short(hintedHead)} are judged again`,
      );
    }
    return { settled: false, stranded };
  }
  if (exempted && recovering) {
    [state, description, reason] = unexempted;
    log(
      `PR #${String(number)} is judged on another PR's run, so its exemption is not posted: ${context}=${state} instead (${reason}); its own runs post the exemption, or gh workflow run ai-review.yml -f pr=${String(number)}`,
    );
  } else if (exempted) {
    const peers = othersOnHead(repo, number, head);
    if (peers.length > 0) {
      [state, description, reason] = unexempted;
      log(
        `PR #${String(number)}: open PR(s) ${JSON.stringify(peers)} reached head ${short(head)} while it was judged, so the exemption is withdrawn and ${context}=${state} is posted instead (${reason})`,
      );
    }
  }
  postStatus(repo, head, state, context, description, targetUrl);
  if (exempted && !recovering && state === 'success') {
    let late = null;
    try {
      late = othersOnHead(repo, number, head);
      if (late.length > 0) {
        [state, description, reason] = unexempted;
        log(
          `PR #${String(number)}: open PR(s) ${JSON.stringify(late)} reached head ${short(head)} as its exemption was posted, so ${context}=${state} is posted over it (${reason})`,
        );
        postStatus(repo, head, state, context, description, targetUrl);
      }
    } catch (error) {
      if (!(error instanceof ApiFailed)) throw error;
      const step = late?.length
        ? `withdrawing it for open PR(s) ${JSON.stringify(late)}`
        : 'listing the open PRs on that head afterwards';
      throw new ExemptionNotWithdrawn(
        `PR #${String(number)}'s exemption put ${context}=success on ${short(head)}, and ${step} failed, so a PR sharing that head may show success without a review; re-judge each such PR with gh workflow run ai-review.yml -f pr=<n> (${error.message})`,
      );
    }
  }
  return { settled: true, stranded };
}

function judgeUntilSettled(
  repo,
  number,
  context,
  targetUrl,
  pendingMinutes,
  hintedHead = null,
  recovering = false,
) {
  const stranded = [];
  for (let attempt = 1; attempt <= JUDGE_ATTEMPTS; attempt++) {
    const result = judge(repo, number, context, targetUrl, pendingMinutes, hintedHead, recovering);
    for (const other of result.stranded) if (!stranded.includes(other)) stranded.push(other);
    if (result.settled) return stranded;
    if (attempt < JUDGE_ATTEMPTS)
      log(
        `PR #${String(number)}: judging again, attempt ${String(attempt + 1)} of ${String(JUDGE_ATTEMPTS)}`,
      );
  }
  log(
    `PR #${String(number)} kept moving for ${String(JUDGE_ATTEMPTS)} attempts, so its head stays pending: re-judge it with gh workflow run ai-review.yml -f pr=${String(number)}`,
  );
  return stranded;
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
    const queue = numbers.map((number) => ({
      number,
      hint: eventHead(eventName, event, repo, number),
      recovering: false,
    }));
    const judged = new Set(numbers);
    while (queue.length > 0) {
      const { number, hint, recovering } = queue.shift();
      try {
        const stranded = judgeUntilSettled(
          repo,
          number,
          context,
          targetUrl,
          pendingMinutes,
          hint,
          recovering,
        );
        for (const other of stranded) {
          if (judged.has(other)) continue;
          judged.add(other);
          queue.push({ number: other, hint: null, recovering: true });
        }
      } catch (error) {
        if (error instanceof ExemptionNotWithdrawn) {
          log(error.message);
          console.info(`::error::${error.message}`);
          failed.push(number);
          continue;
        }
        if (!(error instanceof ApiFailed)) throw error;
        log(
          `PR #${String(number)}: an API call failed, so its status is left pending (or missing, if posting pending failed): ${error.message}`,
        );
        failed.push(number);
      }
    }
    if (failed.length > 0) {
      log(
        `${String(failed.length)} of ${String(judged.size)} PR(s) not judged (${failed.map((n) => `#${String(n)}`).join(', ')}); dispatch each again once the API answers`,
      );
      return 1;
    }
  } catch (error) {
    if (error instanceof BadInput) {
      log(error.message);
      return 2;
    }
    if (error instanceof ApiFailed) {
      log(
        `an API call failed, so the status is left pending (or missing, if posting pending failed): ${error.message}`,
      );
      return 1;
    }
    throw error;
  }
  return 0;
}

process.exit(main());
