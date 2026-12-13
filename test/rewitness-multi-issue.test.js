/**
 * plus2 #3771, third path (plus2 7d7a333, PR #3723 naming #3719 #3720 #3414 #3341): the PR head had no tracking.md for
 * #3719 or #3720 and code after the witness for #3414 and #3341. The record on main (#3731) holds #3719's tracking and
 * witnesses a main commit that contains the whole squash. A "tracking.md missing" reason is now coverable like the
 * after-witness one, and a record for one issue the squash names whose witness covers the squash commit covers the
 * commit for every issue it names. Any other reason still stays a finding, and with no covering record all are listed.
 */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeRepo, tracking, verification, buildIssue, TEST } = require("./helpers/repo");
const { audit } = require("../lib/audit");

const STUB = path.join(__dirname, "helpers", "gh-stub.js");
fs.chmodSync(STUB, 0o755);

const MUL = "module.exports = (a, b) => a * b;\n";
const MUL_TEST = "const test = require('node:test');\nconst assert = require('node:assert');\nconst mul = require('../src/mul');\ntest('multiplies', () => assert.strictEqual(mul(2, 3), 6));\n";

const pushMain = (repo) => repo.git("push", "-q", "origin", "HEAD:main");
const squashed = (repo, branch, number, subject, head) => {
  repo.git("checkout", "-q", "-B", "main", "origin/main");
  repo.git("merge", "-q", "--squash", branch);
  const sha = repo.commit(subject);
  pushMain(repo);
  return { sha, pr: { number, merge_commit_sha: sha, head: { sha: head, ref: branch }, title: subject.split("\n")[0], body: "" } };
};

/** One PR: issue n's fix and test with no tracking.md at all. */
function untracked(repo, n) {
  repo.git("checkout", "-q", "-b", `issue-${n}`, "origin/main");
  repo.write("src/add.js", "module.exports = (a, b) => a + b;\n");
  repo.write("test/add.test.js", TEST);
  const head = repo.commit(`fix add (Refs #${n})`);
  repo.git("push", "-q", "origin", "HEAD:refs/pull/1/head");
  return squashed(repo, `issue-${n}`, 1, `fix add (#1)\n\nRefs #${n}`, head);
}

/** One PR for two issues: n1 witnessed then n2's code added on top, n2 with no tracking (or a broken one). */
function twoIssues(repo, n1, n2, o = {}) {
  const first = buildIssue(repo, n1);
  repo.write("src/mul.js", MUL);
  repo.write("test/mul.test.js", MUL_TEST);
  if (o.n2Tracking) {
    repo.write(`.claude/tracking/issue-${n2}/tracking.md`, tracking(n2, { omit: ["lessons"] }));
    repo.write(`.claude/tracking/issue-${n2}/verification.jsonl`, verification(first.tip));
  }
  const head = repo.commit(`add mul (Refs #${n2})`);
  repo.git("push", "-q", "origin", "HEAD:refs/pull/1/head");
  return squashed(repo, `issue-${n1}`, 1, `add and mul (#1)\n\nRefs #${n1}\nRefs #${n2}`, head);
}

/** The record PR: tracking only for n, naming `witnessed` as the sha every AC line was proven at. */
function record(repo, n, witnessed, number) {
  repo.git("checkout", "-q", "-b", `record-${n}-${number}`, "origin/main");
  repo.write(`.claude/tracking/issue-${n}/tracking.md`, tracking(n));
  repo.write(`.claude/tracking/issue-${n}/verification.jsonl`, verification(witnessed));
  const head = repo.commit(`re-witness #${n} (Refs #${n})`);
  repo.git("push", "-q", "origin", `HEAD:refs/pull/${number}/head`);
  return squashed(repo, `record-${n}-${number}`, number, `re-witness #${n} (#${number})\n\nRefs #${n}`, head);
}

function run(repo, merges) {
  const file = path.join(repo.tmp, "gh-state.json");
  fs.writeFileSync(file, JSON.stringify({ pulls: Object.fromEntries(merges.map((m) => [m.sha, [m.pr]])), issues: [], labels: [] }));
  process.env.CATALINA_GH = STUB;
  process.env.CATALINA_GH_STATE = file;
  return audit({ cwd: repo.cwd, since: "72h", dryRun: true });
}

const whats = (r) => r.findings.map((f) => f.what).sort();

test("#3771 AC6 (control): tracking.md missing at the PR head and no record on main → listed", () => {
  const repo = makeRepo();
  const m = untracked(repo, 420);
  const r = run(repo, [m]);
  assert.deepStrictEqual(whats(r), ["PR #1, issue #420"], JSON.stringify(r.findings));
  assert.deepStrictEqual(r.findings[0].reasons, ["tracking.md missing for issue 420"]);
});

test("#3771 AC6: tracking.md missing at the PR head, a record on main that witnesses the squash → not listed", () => {
  const repo = makeRepo();
  const m = untracked(repo, 421);
  const rec = record(repo, 421, m.sha, 2);
  const r = run(repo, [m, rec]);
  assert.deepStrictEqual(r.findings, [], JSON.stringify(r.findings));
});

test("#3771 AC7 (control): a squash naming two issues with no record on main → both listed", () => {
  const repo = makeRepo();
  const m = twoIssues(repo, 430, 431);
  const r = run(repo, [m]);
  assert.deepStrictEqual(whats(r), ["PR #1, issue #430", "PR #1, issue #431"], JSON.stringify(r.findings));
});

test("#3771 AC7: a record for one issue whose witness covers the whole squash clears it for every issue it names", () => {
  const repo = makeRepo();
  const m = twoIssues(repo, 432, 433);
  const rec = record(repo, 432, m.sha, 2);
  const r = run(repo, [m, rec]);
  assert.deepStrictEqual(r.findings, [], JSON.stringify(r.findings));
});

test("#3771 AC8: an issue the squash names with another reason (tracking section dropped) stays listed beside the covering record", () => {
  const repo = makeRepo();
  const m = twoIssues(repo, 434, 435, { n2Tracking: true });
  const rec = record(repo, 434, m.sha, 2);
  const r = run(repo, [m, rec]);
  assert.deepStrictEqual(whats(r), ["PR #1, issue #435"], JSON.stringify(r.findings));
  assert.ok(r.findings[0].reasons.some((x) => /Lessons applied/.test(x)), JSON.stringify(r.findings[0].reasons));
});
