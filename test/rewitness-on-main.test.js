/**
 * plus2 #3771: a follow-up code PR on an already-witnessed issue is squash-merged, and a record PR that re-witnesses it
 * lands on main afterwards. The audit checks the squash at its PR head, which never holds that record, so it listed the
 * commit forever (plus2 a611c6b, 3a74d1f, 7d7a333). It now also accepts a commit that main's tip witnesses.
 */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeRepo, tracking, verification, buildIssue, TEST } = require("./helpers/repo");
const { audit } = require("../lib/audit");

const STUB = path.join(__dirname, "helpers", "gh-stub.js");
fs.chmodSync(STUB, 0o755);

const FIXED2 = "module.exports = (a, b) => Number(a) + Number(b);\n";
const TEST2 = "const test = require('node:test');\nconst assert = require('node:assert');\nconst add = require('../src/add');\ntest('adds strings', () => assert.strictEqual(add('2', '3'), 5));\n";

const pushMain = (repo) => repo.git("push", "-q", "origin", "HEAD:main");
const squashed = (repo, branch, number, subject, head) => {
  repo.git("checkout", "-q", "-B", "main", "origin/main");
  repo.git("merge", "-q", "--squash", branch);
  const sha = repo.commit(subject);
  pushMain(repo);
  return { sha, pr: { number, merge_commit_sha: sha, head: { sha: head, ref: branch }, title: subject, body: "" } };
};

/** Issue n witnessed and squash-merged (PR 1), then a code follow-up squash-merged as PR 2. */
function witnessedThenFollowedUp(repo, n) {
  const first = buildIssue(repo, n);
  repo.git("push", "-q", "origin", `HEAD:refs/pull/1/head`);
  const m1 = squashed(repo, `issue-${n}`, 1, `fix add (#1)\n\nRefs #${n}`, first.tip);
  repo.git("checkout", "-q", "-b", `issue-${n}-followup`, "origin/main");
  repo.write("src/add.js", FIXED2);
  repo.write("test/add-strings.test.js", TEST2);
  const head = repo.commit(`add takes numeric strings (Refs #${n})`);
  repo.git("push", "-q", "origin", `HEAD:refs/pull/2/head`);
  const m2 = squashed(repo, `issue-${n}-followup`, 2, `add takes numeric strings (#2)\n\nRefs #${n}`, head);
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

test("#3771 AC1 (control): before the record PR lands, the follow-up is a finding naming the code after the witness", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenFollowedUp(repo, 400);
  const r = run(repo, [m1, m2]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
  assert.ok(r.findings[0].reasons.some((x) => /commits after the witnessed sha change code \(src\/add\.js, test\/add-strings\.test\.js\)/.test(x)), JSON.stringify(r.findings[0].reasons));
});

test("#3771 AC2: once a record PR on main witnesses the squash commit, the audit lists nothing", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenFollowedUp(repo, 401);
  const rec = record(repo, 401, m2.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings, [], JSON.stringify(r.findings));
});

test("#3771 AC3: a record that witnesses an older sha than the squash commit is still a finding", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenFollowedUp(repo, 402);
  const rec = record(repo, 402, m1.sha, 3);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
});

test("#3771 AC4: code landing on the issue after the record is a finding; the commit the record covers is not", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenFollowedUp(repo, 403);
  const rec = record(repo, 403, m2.sha, 3);
  repo.git("checkout", "-q", "-b", "issue-403-later", "origin/main");
  repo.write("src/add.js", "module.exports = (a, b) => Number(a || 0) + Number(b || 0);\n");
  repo.write("test/add-later.test.js", TEST2.replace("adds strings", "adds a missing arg").replace("add('2', '3'), 5", "add(undefined, 1), 1"));
  const head = repo.commit("later tweak (Refs #403)");
  repo.git("push", "-q", "origin", "HEAD:refs/pull/4/head");
  const m4 = squashed(repo, "issue-403-later", 4, "later tweak (#4)\n\nRefs #403", head);
  const r = run(repo, [m1, m2, rec, m4]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m4.sha], JSON.stringify(r.findings));
});

test("#3771 AC5: a record PR on main that fails check for another reason leaves the finding", () => {
  const repo = makeRepo();
  const { m1, m2 } = witnessedThenFollowedUp(repo, 404);
  repo.git("checkout", "-q", "-b", "record-404", "origin/main");
  repo.write(".claude/tracking/issue-404/tracking.md", tracking(404, { omit: ["premortem"] }));
  repo.write(".claude/tracking/issue-404/verification.jsonl", verification(m2.sha));
  const head = repo.commit("re-witness #404 (Refs #404)");
  repo.git("push", "-q", "origin", "HEAD:refs/pull/3/head");
  const rec = squashed(repo, "record-404", 3, "re-witness #404 (#3)\n\nRefs #404", head);
  const r = run(repo, [m1, m2, rec]);
  assert.deepStrictEqual(r.findings.map((f) => f.sha), [m2.sha], JSON.stringify(r.findings));
});
