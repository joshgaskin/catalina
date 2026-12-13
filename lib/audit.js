/**
 * Catalina — `catalina audit`: did everything on the default branch pass the gate?
 *
 * The pre-push hook can't see merges done on GitHub (`gh pr merge`) or pushes made with
 * hooks skipped, so this runs `catalina check` again over the last window of commits on
 * the default branch (stateless: no notes, no cursor) and files one GitHub issue per
 * commit that never passed, deduped by title. A commit is accepted when:
 *   - it touches only .claude/tracking/**
 *   - it is a quick commit (no issue >= enforce_from) outside no_undo
 *   - its issue passes `catalina check` at the commit (direct pushes), or at the PR head
 *     for squash/merge commits (the issue then also comes from the PR branch name/body)
 * A squash commit whose PR-head check fails on "commits after the witnessed sha change code" or "tracking.md missing"
 * (plus red-proof reasons that the record re-proves) is also accepted when a later tracking-only commit on the default
 * branch passes for that issue, or for another issue the squash names, with a witness at or after the commit: the record PR that re-witnessed it landed on main after the squash,
 * which the frozen PR head can never show (#3771).
 * An issue this audit filed (catalina-unchecked) that a commit or PR names is never checked as work:
 * a repair PR saying "Closes #<audit issue>" would otherwise file the next one (#13).
 */
const fs = require("fs");
const { execFileSync } = require("child_process");
const g = require("./git");
const cfgLib = require("./config");
const { check, noteOnly, refsIssue, issueBase, TRACKING_ONLY } = require("./check");
const { gate } = require("./prepush");
const gatelog = require("./gatelog");

const LABEL = "catalina-unchecked";
const CAP = 5;

function ghRun(args) {
  return execFileSync(process.env.CATALINA_GH || "gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
const ghJson = (args) => JSON.parse(ghRun(args) || "null");

/** The PRs GitHub links to a commit. A commit GitHub doesn't have (never pushed there) has none; any other error throws. */
function prsFor(slug, sha) {
  try {
    return ghJson(["api", `repos/${slug}/commits/${sha}/pulls`]);
  } catch (e) {
    if (/No commit found|HTTP 422/.test(`${e.stderr || ""}${e.message}`)) return [];
    throw e;
  }
}

function windowStart(since) {
  const m = String(since).match(/^(\d+)([hd])$/);
  if (!m) throw new Error(`--since must look like 72h or 3d, got "${since}"`);
  return new Date(Date.now() - Number(m[1]) * (m[2] === "h" ? 3600e3 : 86400e3));
}

const slugOf = cfgLib.repoSlug;

/**
 * The issue numbers this audit filed (label or title). A repair PR that says "Closes #<one>" is
 * fixing that finding, not doing work under it, so checking it as an issue would file the next one (#13).
 */
function auditIssues(slug) {
  const list = (args) => ghJson(["issue", "list", "-R", slug, "--state", "all", ...args, "--json", "number,title", "--limit", "1000"]) || [];
  const titled = list(["--search", `${LABEL}: in:title`]).filter((i) => i.title.startsWith(`${LABEL}:`));
  return new Set([...list(["--label", LABEL]), ...titled].map((i) => i.number));
}

/**
 * A PR body names its own issues on a line that starts with the keyword ("Closes #12", "Refs #3, Refs #4") or
 * at the end of one ("... tests pass. Refs #2275."). A mention mid-sentence or in a code span is usually about
 * some other PR ("#2413 (Refs #2392) left a step out"), and checking it as this PR's work files a finding no
 * change on main can clear (#17).
 */
const REF = "(?:refs?|close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+#\\d+";
function bodyRefs(body) {
  const lines = String(body).replace(/`[^`\n]*`/g, "").split("\n");
  const own = lines.flatMap((l) =>
    new RegExp(`^\\s*(?:[-*]\\s+)?${REF}`, "i").test(l) ? [l] : (l.match(new RegExp(`\\b${REF}[\\s).,;:]*$`, "i")) || []));
  return g.issueRefs(own.join("\n"));
}

function prIssues(pr, message, cfg, skip) {
  const ns = new Set([...g.issueRefs(message), ...bodyRefs(pr.body || ""), ...g.issueRefs(pr.title || "")]);
  const m = String(pr.head?.ref || "").match(new RegExp(cfg.branch_issue_pattern));
  if (m) ns.add(Number(m[1] || m[2]));
  return [...ns].filter((n) => n >= cfg.enforce_from && !skip().has(n));
}

const AFTER_WITNESS = /^commits after the witnessed sha change code/;
const NO_TRACKING = /^tracking\.md missing for issue \d+$/;
const COVERABLE = (x) => AFTER_WITNESS.test(x) || NO_TRACKING.test(x);

/**
 * #3771: the PR-head check failed because code landed after the witness, or the PR head had no tracking.md for n. True
 * when a tracking-only commit that names n, landed on the default branch after this squash commit, passes `catalina
 * check` for n with a witnessed sha that is the squash commit or a descendant of it, so that witness covers this commit's
 * change. Checking at that record commit (not the tip) keeps the answer when later code lands on the issue; that code
 * gets its own finding.
 * Red-proof reasons beside those are accepted too, when the record also red-proves this commit's own tests from the
 * issue's base (with the record's mutant lines): a test that already passed at the PR's base, where the fix was on main,
 * can fail there (plus2 3a74d1f).
 * With no red-proof reasons, a record for another issue the squash names covers n too: its witness covers the whole
 * commit (plus2 7d7a333, whose one record is #3719's). Any other failure at the PR head, or a witness older than the
 * commit, stays a finding.
 */
const RECORDS = 5;
function rewitnessedOnMain(n, squash, headResult, cfg, cwd, siblings = [], memo = new Map()) {
  const rest = headResult.reasons.filter((x) => !COVERABLE(x));
  const red = new Set(headResult.redReasons || []);
  if (rest.length === headResult.reasons.length || !rest.every((x) => red.has(x))) return false;
  const recs = covering(n, squash, cfg, cwd, memo);
  if (!rest.length) return recs.length > 0 || siblings.some((m) => m !== n && covering(m, squash, cfg, cwd, memo).length > 0);
  // Only this commit's red proof: the issue's older code was red-proven when it was witnessed.
  return recs.some((rec) => check(n, { cwd, sha: rec.sha, base: issueBase(n, rec.sha, cfg, cwd), issueCommits: [squash], source: "commit", red: "miss", config: cfg }).ok);
}

/** The record commits on the default branch after `squash` whose check for n passes with a witness covering it. */
function covering(n, squash, cfg, cwd, memo) {
  if (memo.has(n)) return memo.get(n);
  const records = g.commits(squash.sha, cfg.defaultRef, cwd, ["--first-parent"]).filter((c) => refsIssue(c.message, n) && c.files.length && c.files.every((f) => TRACKING_ONLY.test(f)));
  const out = records.slice(0, RECORDS).filter((rec) => {
    const r = check(n, { cwd, sha: rec.sha, source: "commit", red: "miss", config: cfg });
    return r.ok && r.witnessed && g.isAncestor(squash.sha, r.witnessed, cwd);
  });
  memo.set(n, out);
  return out;
}

/** Findings for the window: [{sha, what, reasons}]. */
function findings(cfg, cwd, since) {
  const slug = slugOf(cfg, cwd);
  const all = g.commits(null, cfg.defaultRef, cwd, ["--first-parent", `--since=${windowStart(since).toISOString()}`]);
  const out = [];
  const issueTips = new Map(); // issue -> latest direct commit referencing it (evidence commits included)
  const issuesWithCode = new Set();
  let audited;
  const skip = () => (audited ||= auditIssues(slug));

  for (const c of all) {
    if (!c.files.some((f) => !TRACKING_ONLY.test(f))) {
      for (const n of g.issueRefs(c.message)) if (issueTips.has(n)) issueTips.set(n, c.sha);
      continue;
    }
    if (g.show(`${c.sha}^`, cfgLib.CONFIG_PATH, cwd) === null) continue; // before (or the commit of) adoption
    const pr = (prsFor(slug, c.sha) || []).find((p) => p.merge_commit_sha === c.sha);
    if (pr) {
      const issues = prIssues(pr, c.message, cfg, skip);
      const parent = g.out(["rev-parse", `${c.sha}^1`], cwd);
      if (!issues.length) {
        const reasons = gate([{ ...c, message: "" }], cfg, cwd, c.sha);
        if (reasons.length) out.push({ sha: c.sha, what: `PR #${pr.number} (no issue)`, reasons });
        continue;
      }
      g.tryGit(["fetch", "-q", cfg.remote, `refs/pull/${pr.number}/head`], cwd);
      if (g.tryGit(["cat-file", "-e", `${pr.head.sha}^{commit}`], cwd) === null) {
        out.push({ sha: c.sha, what: `PR #${pr.number}`, reasons: [`PR head ${pr.head.sha.slice(0, 7)} can't be fetched, so it can't be checked`] });
        continue;
      }
      const base = g.mergeBase(pr.head.sha, parent, cwd);
      const issueCommits = g.commits(base, pr.head.sha, cwd);
      const memo = new Map(); // issue -> records on main covering this squash commit
      for (const n of issues) {
        // A tracking-only note for n riding on other issues' code isn't n's work (plus2 #2943).
        if (noteOnly(n, issueCommits, issues)) continue;
        const r = check(n, { cwd, sha: pr.head.sha, base, issueCommits, allCommitsAreIssue: true, source: "commit", red: "miss", config: cfg });
        if (!r.ok && !rewitnessedOnMain(n, c, r, cfg, cwd, issues, memo)) out.push({ sha: c.sha, what: `PR #${pr.number}, issue #${n}`, reasons: r.reasons });
      }
      continue;
    }
    const enforced = g.issueRefs(c.message).filter((n) => n >= cfg.enforce_from && !skip().has(n));
    if (enforced.length) enforced.forEach((n) => (issueTips.set(n, c.sha), issuesWithCode.add(n)));
    else {
      const reasons = gate([c], cfg, cwd, c.sha);
      if (reasons.length) out.push({ sha: c.sha, what: "quick commit", reasons });
    }
  }
  for (const [n, sha] of [...issueTips].filter(([n]) => issuesWithCode.has(n))) {
    const r = check(n, { cwd, sha, source: "commit", red: "miss", config: cfg });
    if (!r.ok) out.push({ sha, what: `issue #${n}`, reasons: r.reasons });
  }
  return out;
}

function exists(title, slug) {
  return (ghJson(["issue", "list", "-R", slug, "--state", "all", "--search", `${title} in:title`, "--json", "title", "--limit", "20"]) || []).some((i) => i.title === title);
}

function body(f) {
  return [
    `Commit \`${f.sha}\` (${f.what}) is on the default branch but never passed \`catalina check\`:`,
    "",
    ...f.reasons.map((r) => `- ${r}`),
    "",
    "Fix: witness it and push the evidence (`catalina check <N> --witness`), or revert the commit. Filed by `catalina audit`.",
  ].join("\n");
}

function file(list, dryRun, slug) {
  const fresh = list.filter((f) => !exists(`${LABEL}: ${f.sha.slice(0, 7)}`, slug));
  if (dryRun || !fresh.length) return fresh;
  ghRun(["label", "create", LABEL, "-R", slug, "--force", "--color", "B60205", "--description", "On the default branch without passing catalina check"]);
  for (const f of fresh.slice(0, CAP)) ghRun(["issue", "create", "-R", slug, "--title", `${LABEL}: ${f.sha.slice(0, 7)}`, "--label", LABEL, "--body", body(f)]);
  const rest = fresh.slice(CAP);
  if (rest.length) {
    const title = `${LABEL}: summary ${new Date().toISOString().slice(0, 10)}`;
    if (!exists(title, slug)) {
      const text = [`${rest.length} more commits never passed \`catalina check\`:`, "", ...rest.map((f) => `- \`${f.sha.slice(0, 7)}\` ${f.what}: ${f.reasons[0]}`)].join("\n");
      ghRun(["issue", "create", "-R", slug, "--title", title, "--label", LABEL, "--body", text]);
    }
  }
  return fresh;
}

/**
 * The gate runs in the window, from the shared gate log (lib/gatelog.js): { file, runs, wouldBlock, days, landed }.
 * Throws when the log is missing, or when commits landed on the default branch in the window and not one gate run was
 * logged: that report would say "0 would-blocks" about a gate that never ran (#21).
 */
function shadowReport(cfg, cwd, since) {
  const slug = slugOf(cfg, cwd);
  const { file, entries } = gatelog.read(slug);
  const start = windowStart(since).getTime();
  const runs = entries.filter((l) => Date.parse(l.at) >= start);
  const landed = g.commits(null, cfg.defaultRef, cwd, ["--first-parent", `--since=${new Date(start).toISOString()}`]).filter((c) => !c.files.length || c.files.some((f) => !TRACKING_ONLY.test(f))).length;
  if (landed && !runs.length) {
    throw new Error(`${landed} commit(s) landed on ${cfg.defaultRef} in the last ${since} and ${file} has no gate run in that window: the gate isn't running where the merges happen`);
  }
  const days = new Map();
  for (const l of runs.filter(gatelog.wouldBlock)) {
    const d = l.at.slice(0, 10);
    if (!days.has(d)) days.set(d, { day: d, count: 0, items: [] });
    const day = days.get(d);
    day.count++;
    day.items.push({ sha: l.sha, host: l.host, kind: l.kind, reasons: l.reasons });
  }
  return { file, runs: runs.length, wouldBlock: runs.filter(gatelog.wouldBlock).length, landed, days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)) };
}

function audit(opts = {}) {
  const { cwd = process.cwd(), since = "72h", dryRun = false } = opts;
  const cfg = cfgLib.load(cwd);
  if (!cfg) return { adopted: false, findings: [] };
  g.git(["fetch", "-q", cfg.remote], cwd);
  if (opts.shadowReport) return { adopted: true, ...shadowReport(cfg, cwd, since) };
  const list = findings(cfg, cwd, since);
  const filed = file(list, dryRun, slugOf(cfg, cwd));
  return { adopted: true, findings: list, filed };
}

function main(opts) {
  try {
    const r = audit(opts);
    if (opts.json) return console.log(JSON.stringify(r)), 0;
    if (!r.adopted) return console.log("catalina audit: no .catalina/config.json on the default branch; nothing to audit"), 0;
    if (r.days) {
      console.log(`catalina audit: ${r.runs} gate run(s) in the last ${opts.since} (${r.file}), ${r.wouldBlock} would have been blocked; ${r.landed} commit(s) landed`);
      for (const d of r.days) console.log(`${d.day}: ${d.count} would-block(s)\n${d.items.map((i) => `  ${String(i.sha || "?").slice(0, 7)} ${i.kind || "push"} on ${i.host}: ${i.reasons.join("; ")}`).join("\n")}`);
      return 0;
    }
    if (!r.findings.length) console.log(`catalina audit: every commit in the last ${opts.since} passed`);
    for (const f of r.findings) console.log(`${f.sha.slice(0, 7)} ${f.what}\n${f.reasons.map((x) => `  - ${x}`).join("\n")}`);
    if (!opts.dryRun && r.filed.length) console.log(`filed ${Math.min(r.filed.length, CAP)} issue(s)${r.filed.length > CAP ? " + a summary" : ""}`);
    return 0;
  } catch (e) {
    process.stderr.write(`catalina audit failed: ${e.message}\n`);
    return 1;
  }
}

module.exports = { audit, main, findings };
