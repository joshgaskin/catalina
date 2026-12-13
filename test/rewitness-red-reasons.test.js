/**
 * plus2 #3771, second path (plus2 3a74d1f): the follow-up PR's head check fails on code after the witness AND on a red
 * proof, because its new test already passes at the PR's base (main had the fix). The record on main red-proves the
 * issue from the issue's own base, where that test fails, and witnesses the squash commit. #47 refused it because the
 * after-witness reason wasn't the only one. Red-proof reasons are now accepted beside it when the record's check, with
 * the squash commit counted as the issue's (3a74d1f's message says "(#2804)", no Refs), red-proves its tests; any other
 * reason still leaves the finding.
 */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeRepo, tracking, verification, buildIssue } = require("./helpers/repo");
const { audit } = require("../lib/audit");

const STUB = path.join(__dirname, "helpers", "gh-stub.js");
fs.chmodSync(STUB, 0o755);

// Passes wherever add() is fixed: at the follow-up PR's base it proves nothing; at the issue's base (buggy add) it fails.
const TEST2 = "const test = require('node:test');\nconst assert = require('node:assert');\nconst add = require('../src/add');\ntest('adds negatives', () => assert.strictEqual(add(-2, -3), -5));\n";
// Passes even with the buggy add (0 - 0 is 0): it proves nothing from any base.
const TEST_NOTHING = TEST2.replace("add(-2, -3), -5", "add(0, 0), 0");

const pushMain = (repo) => repo.git("push", "-q", "origin", "HEAD:main");
const squashed = (repo, branch, number, subject, head) => {
  repo.git("checkout", "-q", "-B", "main", "origin/main");
  repo.git("merge", "-q", "--squash", branch);
  const sha = repo.commit(subject);
  pushMain(repo);
  return { sha, pr: { number, merge_commit_sha: sha, head: { sha: head, ref: branch }, title: subject.split("\n")[0], body: "" } };
};

/** Issue n witnessed and squash-merged (PR 1), then a test-only follow-up squash-merged as PR 2. */
function witnessedThenTestAdded(repo, n, o = {}) {
  const first = buildIssue(repo, n);
  repo.git("push", "-q", "origin", "HEAD:refs/pull/1/head");
  const m1 = squashed(repo, `issue-${n}`, 1, `fix add (#1)\n\nRefs #${n}`, first.tip);
  repo.git("checkout", "-q", "-b", `issue-${n}-followup`, "origin/main");
  repo.write("test/add-negatives.test.js", o.testText || TEST2);
  if (o.dropLessons) repo.write(`.claude/tracking/issue-${n}/tracking.md`, tracking(n, { omit: ["lessons"] }));
  const head = repo.commit(o.unnamed ? "pin negatives" : `pin negatives (Refs #${n})`);
  repo.git("push", "-q", "origin", "HEAD:refs/pull/2/head");
  const m2 = squashed(repo, `issue-${n}-followup`, 2, o.unnamed ? `pin negatives (#${n}) (#2)` : `pin negatives (#2)\n\nRefs #${n}`, head);
  return { m1, m2 };
}

/** The record PR: tracking only, naming `witnessed` as the sha every AC line was proven at. */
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

const AFTER = /commits after the witnessed sha change code \(test\/add-negatives\.test\.js\)/;
const PROVES_NOTHING = /test\/add-negatives\.test\.js already passes on main, proves nothing/;

test("#3771 AC2 (control): with no record on main, the follow-up is listed with both reasons", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenTestAdded(repo, 410);
  const r = run(repo, [m1, m2]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
  assert.ok(r.findings[0].reasons.some((x) => AFTER.test(x)), JSON.stringify(r.findings[0].reasons));
  assert.ok(r.findings[0].reasons.some((x) => PROVES_NOTHING.test(x)), JSON.stringify(r.findings[0].reasons));
});

test("#3771 AC1: a record on main that witnesses the squash and red-proves its test clears both reasons", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenTestAdded(repo, 411);
  const rec = record(repo, 411, m2.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings, [], JSON.stringify(r.findings));
});

test("#3771 AC1b: 3a74d1f's shape, a squash message naming the issue without Refs, clears the same way", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenTestAdded(repo, 412, { unnamed: true });
  const rec = record(repo, 412, m2.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings, [], JSON.stringify(r.findings));
});

test("#3771 AC3: a test that proves nothing from the issue's own base either stays listed though the record witnesses it", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenTestAdded(repo, 414, { unnamed: true, testText: TEST_NOTHING });
  const rec = record(repo, 414, m2.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
  assert.ok(r.findings[0].reasons.some((x) => PROVES_NOTHING.test(x)), JSON.stringify(r.findings[0].reasons));
});

test("#3771 P2: a non-red reason at the PR head (tracking section dropped) stays listed though the record fixes it", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenTestAdded(repo, 413, { dropLessons: true });
  const rec = record(repo, 413, m2.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
  assert.ok(r.findings[0].reasons.some((x) => /Lessons applied/.test(x)), JSON.stringify(r.findings[0].reasons));
});
