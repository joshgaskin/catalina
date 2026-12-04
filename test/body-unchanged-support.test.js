/**
 * #44 (plus2 #3465): a dependency upgrade that forces test-side changes (a type annotation, an import, a mock factory)
 * changes test files without changing any test. By the matching a mutant name uses, a test whose body matches one at
 * the base is no change, so such a file holds nothing to red-prove: it is support, as #41 made unreported files
 * support, but only beside a changed test file that proves red itself or a valid mutant line. Alone it still fails.
 */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeRepo, tracking, verification, TEST, FIXED, ROOT } = require("./helpers/repo");
const { check } = require("../lib/check");

const run = (repo, n, o = {}) => check(n, { cwd: repo.cwd, source: "commit", red: "run", ...o });
const has = (r, re) => r.reasons.some((x) => re.test(x));
const why = (r) => r.reasons.join("\n");

const O = "test/other.test.js";
const HEAD = "const test = require('node:test');\nconst assert = require('node:assert');\n";
const BODIES = "test('is true', () => assert.ok(true));\ntest('adds strings', () => assert.strictEqual('a' + 'b', 'ab'));\n";
const OTHER = HEAD + BODIES;
// What the upgrade forces: an import and a typed helper outside every test; each test's body is as it was.
const MIGRATED = HEAD + "const { strictEqual } = require('node:assert'); // the new runner's type (plus2 #3465)\n" + BODIES.replace("test('is true'", "// moved by the migration\ntest('is true'");
// One body changed: a new claim, which needs its own proof.
const ONE_CHANGED = HEAD + BODIES.replace("assert.ok(true)", "assert.ok(1 === 1)");

/**
 * Issue n on a base that has OTHER: the fix commit writes `files` (path -> text), then a tracking commit names it.
 * `lines` are extra verification lines; `patches` (name -> text) go under the tracking dir.
 */
function issue(repo, n, files, { lines = [], patches = {} } = {}) {
  repo.git("checkout", "-q", "-b", `issue-${n}`, "origin/main");
  for (const [f, t] of Object.entries(files)) repo.write(f, t);
  const fix = repo.commit(`fix (Refs #${n})`);
  const dir = `.claude/tracking/issue-${n}`;
  repo.write(`${dir}/tracking.md`, tracking(n));
  repo.write(`${dir}/verification.jsonl`, verification(fix) + lines.map((l) => JSON.stringify(l) + "\n").join(""));
  for (const [name, text] of Object.entries(typeof patches === "function" ? patches(repo) : patches)) repo.write(`${dir}/${name}`, text);
  return repo.commit(`evidence (Refs #${n})`);
}

function base(o = {}) {
  const repo = makeRepo(o);
  repo.write(O, OTHER);
  repo.commit("other test");
  repo.git("push", "-q", "origin", "HEAD:main");
  return repo;
}

test("#44: a body-unchanged test file is support beside a test that proves red, and the check names it", () => {
  const repo = base();
  const tip = issue(repo, 300, { "src/add.js": FIXED, "test/add.test.js": TEST, [O]: MIGRATED });
  const r = run(repo, 300, { sha: tip });
  assert.deepStrictEqual(r.reasons, []);
  assert.strictEqual(r.ok, true);
  assert.ok(r.notes.some((x) => /test\/other\.test\.js/.test(x) && /every test body matches one at the base/.test(x) && /support/.test(x)), JSON.stringify(r.notes));
});

test("#44: a diff whose only changed tests are body-unchanged still fails, and says why it isn't support", () => {
  const repo = base();
  const tip = issue(repo, 301, { "src/add.js": FIXED, [O]: MIGRATED });
  const r = run(repo, 301, { sha: tip });
  assert.strictEqual(r.ok, false);
  assert.ok(has(r, /test\/other\.test\.js already passes on main/), why(r));
  assert.ok(has(r, /only beside a changed test file that proves red or a valid mutant line/), why(r));
});

test("#44: a file with one changed body still needs its own proof, beside a test that proves red", () => {
  const repo = base();
  const tip = issue(repo, 302, { "src/add.js": FIXED, "test/add.test.js": TEST, [O]: ONE_CHANGED });
  const r = run(repo, 302, { sha: tip });
  assert.strictEqual(r.ok, false);
  assert.ok(has(r, /test\/other\.test\.js already passes on main/), why(r));
});

test("#44: beside a body-unchanged file, a file that passes on main still needs its own proof", () => {
  const repo = base();
  // add.test.js passes on main (the base has the fix) and isn't body-unchanged; other.test.js is.
  repo.write("src/add.js", FIXED);
  repo.commit("fixed on main");
  repo.git("push", "-q", "origin", "HEAD:main");
  const tip = issue(repo, 303, { "test/add.test.js": TEST, [O]: MIGRATED });
  const r = run(repo, 303, { sha: tip });
  assert.strictEqual(r.ok, false);
  assert.ok(has(r, /test\/add\.test\.js already passes on main/), why(r));
  assert.ok(!has(r, /test\/other\.test\.js already passes on main/), why(r));
});

test("#44: a body-unchanged test file is support beside a valid mutant line", () => {
  const VITEST = {
    red_cmd: `node --test --test-reporter='${ROOT}/test/helpers/vitest-json.mjs' --test-reporter-destination={report} {files}`,
    red_parser: "vitest",
  };
  const repo = base({ baseFixed: true, config: VITEST });
  const t = TEST + "test('is a function', () => assert.strictEqual(typeof add, 'function'));\n";
  const mutant = (r) => {
    const p = path.join(r.cwd, "src/add.js");
    fs.writeFileSync(p, "module.exports = (a, b) => a - b;\n");
    const d = r.git("diff", "--", "src/add.js") + "\n";
    fs.writeFileSync(p, FIXED);
    return { "evidence/m.patch": d };
  };
  const line = { red_green: "mutant", patch: "evidence/m.patch", tests: ["test/add.test.js > adds"], reason: "the test pins add(), which main already has" };
  const tip = issue(repo, 304, { "test/add.test.js": t, [O]: MIGRATED }, { lines: [line], patches: mutant });
  const r = run(repo, 304, { sha: tip });
  assert.deepStrictEqual(r.reasons, []);
  assert.ok(r.notes.some((x) => /test\/other\.test\.js/.test(x)), JSON.stringify(r.notes));
});
