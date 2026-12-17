const test = require("node:test");
const assert = require("node:assert");
const g = require("../lib/git");

// plus2 #3746: "Refs #3621-#3650" is a batch range, not issue #3621's work (catalina #50)
test("a range ref names no single issue", () => {
  assert.deepStrictEqual(g.issueRefs("Release notes (Refs #3621-#3650) (#3734)"), []);
  assert.deepStrictEqual(g.issueRefs("Release notes Refs #3621 – #3650"), []);
  assert.deepStrictEqual(g.issueRefs("Release notes Refs #3621 to #3650"), []);
});

test("single and listed refs still count", () => {
  assert.deepStrictEqual(g.issueRefs("fix mul (Refs #202)"), [202]);
  assert.deepStrictEqual(g.issueRefs("Refs #3, Refs #4"), [3, 4]);
  assert.deepStrictEqual(g.issueRefs("Closes #12 - done"), [12]);
});
