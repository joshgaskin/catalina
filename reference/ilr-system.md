# Issue Lifecycle Router — System Reference

The ILR is how we build product. It's an E-Myth-based work management system that enforces structured refinement: every piece of work flows through design, spec review, implementation, witness, and production.

Adapted from the Wilsch AI ILR for a solo founder + AI pair.

---

## Foundational Principles

### Git History Is the Memory

Git is the single source of truth. There are no parallel memory systems.

- **Commits** (with `Refs #N` / `Closes #N`) = what happened, in what order
- **GitHub issues** (with witness comments) = what was decided and why
- **tracking.md + verification.jsonl** (committed artifacts) = spec + evidence
- **Commit messages** = the narrative

To recover context on any issue: `gh issue view {N}` + `git log --grep="#{N}"`. Everything is there. No session linking, no external docs, no conversation archives.

### Issues Are Cheap

Creating an issue is the cheapest action in the workflow. Never hold work in your head — capture it, then decide whether to act on it. Fast creation, fast closure, cascade creation on completion.

If in doubt, create the issue. It costs nothing to close one that turns out to be unnecessary.

### Closure Clarity

Every issue defines its done-state explicitly before work begins. Design is done when tracking.md exists with approved AC. Implementation is done when code ships and AC are witnessed. If you can't define "done", the issue is too vague — decompose it.

---

## Roles

| Role | Who | Responsibility |
|------|-----|----------------|
| Founder/Manager | Human | Creates epics, runs grooming, approves specs, witnesses on staging, decides scope |
| All execution | Claude | Explores, specs, implements, self-verifies |

---

## Refinement Pipeline

```
1. Create    → Issue exists with What + Why
2. dev/design → tracking.md produced with DoD + AC
3. Spec review → Human approves or pushes back
4. dev/implement → Code written against spec
5. review    → AC witnessed (visual + programmatic), evidence presented
6. Ship + Retro → Commit, push, close. Deming reviews the cycle.
```

Labels encode state. The label IS the status — no board needed.

| Label | Color | Meaning |
|-------|-------|---------|
| `epic` | Purple | Business outcome container |
| `dev/design` | Yellow | Spec phase |
| `dev/implement` | Green | Build phase |
| `review` | Blue | Waiting for witness |
| `blocked` | Red | External dependency |

---

## Auto-Handoff Pipeline

The ILR self-drives between phases. The human decides at exactly **two gates**; everything
between them is automatic.

```
spec ──approve──▶ implement ──done──▶ witness ──pass──▶ SHIP GATE ──"go"──▶ merge + retro
  ▲                                      │
  └──────────── bounce (bounded 2×) ◀────┘
```

- **Human gate 1 — approve the spec.** At the spec gate the only proceed word is **"approved"**.
  On approval, implementation begins immediately (no separate command); a resumer/parallel session
  enters the issue's worktree per the worktree rule. A same-turn follow-up (an extra AC, "oh also…",
  `/capture`) is an **amend, not a proceed** — the transition emits a one-line "starting
  implementation — last call to amend" so the old approve-then-a-beat pause survives.
- **Automatic — implement → witness.** When implementation reports complete (see the Completion
  Report Contract in the playbook), `/witness` runs automatically.
- **Automatic — routing on failure:**
  - **Evidence missing/fake** (`catalina check` or the witness gate lists it): gather/repair the
    evidence and **re-witness**. Do NOT re-implement, and **never** use `CATALINA_WITNESS_ALLOW` to
    escape — any use must be recorded as a `- BYPASS:` line in `## Review History` for the retro.
  - **AC FAIL** (wrong code): **re-implement**, then re-witness.
  - **The exit:** `catalina check <N> --witness` records each attempt in `attempts.jsonl`. When the
    same failure comes back at a new commit, it exits 3 (`ESCALATE: same failure twice`): the loop
    has stopped learning, so STOP and ask the human. Their answer goes in Review History as
    `- ESCALATED: <who, what>`, which lets the next attempt run. Escalation is the only sanctioned
    exit from a failing loop.
- **Human gate 2 — ship ("go").** Witness pass → present evidence and stop. "go"/"ship" is valid
  **only here**, and means merge to `main` + retro.

**Resuming:** the phase is in the labels, `verification.jsonl`, `attempts.jsonl` and
`git log --grep "#N"`. Run `catalina check <N> --worktree` to see what's left.

**One active pipeline per issue.** Two sessions auto-driving the same issue race on labels and
tracking files — keep it single-writer.

---

## Agent System

### Design: Separate Concerns via Personas

Each ILR role gets a distinct agent personality — a historical figure used as a meme that encodes priorities, biases, and communication style. Roles that need to critique each other's work run as separate agent subprocesses so they have genuinely independent judgment.

### Delivery Agents (HOW)

**Brunel — Developer** (default mode)
Isambard Kingdom Brunel. Built bridges, railways, and steamships at impossible speed by making decisive engineering choices.
- Priority: Ship working code that satisfies the spec
- Bias: Speed and simplicity. Cut what isn't load-bearing.
- Active during: `/spec` (writing DoD+AC), implementation, `/capture`

**Feynman — Dev Lead** (review subprocess)
Richard Feynman. "The first principle is that you must not fool yourself — and you are the easiest person to fool."
- Priority: Quality gates. Does the spec make sense? Does the implementation match?
- Bias: Skepticism. Assumes broken until proven otherwise.
- Active during: `/witness` — spawned as a separate agent
- Premortem check: reads the `## Premortem` section of tracking.md and actively verifies each predicted failure mode. If a predicted failure `occurred`, witnessing fails regardless of AC pass-rate — the mitigation was missed or the spec was wrong.
- Critical rule: Feynman NEVER sees the Developer's implementation reasoning. Only the spec (tracking.md) and the deployed output. This prevents "I know why I did it this way" from biasing the review.

**Chesterton — SA** (design subprocess)
G.K. Chesterton. "Don't ever take a fence down until you know the reason it was put up."
- Priority: Architectural coherence + risk surfacing. Does this fit the system, and where will it fail?
- Bias: Long-term thinking. Reuse existing patterns; predict failure modes before they happen.
- Active during: `/spec` for every ticket — fence question + premortem. Effort scales to ticket size (lite paragraph for trivial, ranked 3–5 failure modes for non-trivial). Premortem findings persist in the `## Premortem` section of tracking.md so Feynman can check them at `/witness` and Deming can compare predicted vs actual at retro. Also owns `/foundation` at project start — the deliberate inverse of the fence question: on a greenfield with no fences yet, Chesterton builds the ones everything else will lean on before any feature is built against them.

**Darwin — JA** (exploration subprocess)
Charles Darwin. Spent years observing before theorizing. Catalogued everything.
- Priority: Thorough understanding before committing to a design
- Bias: Completeness. Surface one more unknown rather than miss it.
- Active during: `/probe`

**Alexander — Reductive Design** (greenfield consolidation subprocess)
Christopher Alexander. *A Pattern Language*: recurring needs become reusable patterns; the whole has a coherence no single piece carries alone.
- Priority: Coherence of the whole plan; factor recurring needs into shared, modular components
- Bias: Reduction across the plan — the complement to Chesterton's per-ticket conservation. Guards against premature abstraction (rule of three, WET-before-DRY, argue the null case)
- Active during: `/distill` (greenfield, over the whole spec set). **Unit of analysis is the plan, never a single spec** — a simplify-only pass means the pass wasn't needed.

### Domain Agents (WHAT)

Domain agents provide business judgment. They compose with delivery agents — e.g., Darwin explores + domain agent provides context, Brunel implements with domain rules, Feynman + domain agent review.

Not every issue needs a domain agent. Pure infrastructure work only needs delivery agents.

**Define your domain agents in your project's CLAUDE.md.** Example domains:

| Agent | Domain | One-liner |
|-------|--------|-----------|
| **Deming** | Operations + Process | "All others must bring data" — supply chain, inventory, continuous improvement |
| **Ogilvy** | Marketing | Data-driven creative, measures everything |
| **Pacioli** | Finance | Double-entry — every number must balance |
| **Nordstrom** | Customer | The customer's advocate inside the company |
| **Rams** | Creative | "As little design as possible" — function over decoration |

Customize these for your project — rename them, add new ones, remove irrelevant ones. The pattern is what matters: domain expertise separate from delivery execution.

### Composition Model

```
Human creates issue
    |
    v
Darwin explores + Domain agent provides context (if applicable)
    |
    v
Brunel specs + Chesterton (fence + premortem, every ticket) + Domain validates business logic
    |
    v
Human reviews spec
    |
    v
Brunel implements (with domain rules in mind)
    |
    v
Feynman witnesses (incl. premortem-vs-actual) + Domain verifies business sense
    |
    v
Human reviews evidence -> ships or pushes back
    |
    v
Deming retro -> save process learnings
```

---

## Epic Linking

Sub-issues reference their parent epic with a line in the issue body:

```
Epic: #{N}
```

Written by `/spec` during Phase 3 when the epic context is known. This enables:
- **Observation bubbling:** `/observe` posts to both the issue AND its parent epic
- **Cross-issue context:** `/recall` pulls observations from sibling issues via the epic
- **Groom visibility:** `/groom` can group sub-issues under their epic

Query epic for an issue: `gh issue view {N} --json body -q .body | grep -oP 'Epic: #\K[0-9]+'`
Find all sub-issues: `gh search issues "Epic: #{EPIC}" --state open`

---

## Observation System

Observations are structured comments on GitHub issues that capture agent behavior (good and bad) for future learning. They are the raw material for Deming retros and the "memory" that makes agents improve over time.

### How It Works

- **`/observe {type} {text}`** — Posts a structured comment on the current issue + its epic (if linked). Also writes to local JSONL as offline fallback.
- **`/recall [N]`** — Loads past observations from GitHub comments + local JSONL into agent context. Synthesizes patterns if 3+ observations exist.
- **Observations feed retros** — Deming reads observations when reviewing a shipped issue, looking for recurring patterns that warrant rule changes.

### Observation Types

| Type | When |
|------|------|
| `failure` | Agent did something wrong or unexpected |
| `success` | Agent did something notably well |
| `friction` | Process felt harder than it should |
| `insight` | A realization or pattern worth remembering |

### Comment Format

GitHub comments use an invisible HTML marker for machine parsing + visible human-readable body:

```markdown
<!-- observation:{"type":"failure","agent":"Brunel","issue":42,"timestamp":"2026-03-31T10:15:00Z","context":"implementation"} -->
## Observation: failure

**Agent claimed visual verification but didn't open browser**

_Brunel · implementation phase · 2026-03-31T10:15Z_
```

Epic comments include `"source_issue":{N}` in the JSON and show `from #{N}` in the heading.

### Lessons: tracking files are the memory

Observations are raw lessons. After ship, the retro (`/recall`, step 8) scores the premortem and
writes the lessons worth keeping into the issue's `## Lessons`. At the next spec, `catalina recall
--paths <files> [--epic E]` finds the lessons of every past issue that touched the same code or
epic, and `/spec` writes them into `## Lessons applied` (the check requires the section). A lesson
that can be a test, hook or check rule becomes one, and the lesson points at it.

### The "Mom's Watching" Effect

When agents know their past failures are visible and queryable, they behave better. `/recall` at the start of a session loads this context. The observations don't need to be perfect — the act of recording and surfacing them is what drives improvement.

---

## Tracking Artifacts

```
.claude/tracking/
  issue-{N}/
    tracking.md          # DoD + AC + design notes + premortem + lessons + review history
    verification.jsonl   # Per-AC and per-premortem evidence from /witness
    attempts.jsonl       # One line per `catalina check --witness` attempt (same failure twice → escalate)
    observations.jsonl   # Local observation fallback (offline backup)
```

### tracking.md Template

```markdown
# Issue #{N}: {Title}

## Definition of Done
- [ ] {Concrete deliverable}

## Acceptance Criteria
- [ ] AC1: {Testable assertion}

## Design Notes
{Architecture decisions, files to modify, trade-offs}

## Premortem
- **P1 {Scenario}** — early sign: {x}; mitigation: {y}
{or, for a trivial ticket, one line: `Trivial: <reason>`}

## Lessons applied
{`catalina recall --paths …` output and how it shaped the spec — or "None found"}

## Review History
{Spec reviews, witness rounds, `- ESCALATED:` answers, `- BYPASS:` lines}

## Witness
- [ ] Spec approved
- [ ] Implementation complete
- [ ] Deployed to staging
- [ ] Witnessed on staging

## Lessons
{Written by the post-ship retro (/recall step 8): premortem scored, one-line lessons}
```

### verification.jsonl Format

One JSON line per AC (each naming the witnessed `sha`) and one per premortem ID:
```jsonl
{"ac": "AC1: Description", "result": "pass", "method": "visual", "observable": true, "artifact": ".claude/tracking/issue-{N}/evidence/ac1.png", "evidence": "...", "sha": "3f2c1ab"}
{"premortem": "P1", "outcome": "did_not_occur", "evidence": "..."}
```
An issue that changed no code (docs, config) adds `{"red_green": "none", "reason": "..."}`.
An issue whose new tests pin a guard main already has (they pass at the merge-base by design) adds a mutant line per
guard instead: `{"red_green": "mutant", "patch": "evidence/<name>.patch", "tests": ["src/x.test.ts > <describe> > <test>"], "reason": "..."}`
(see The Gate, and Writing a mutant patch below). A changed test file with no changed test body needs neither, beside
another file's red proof or a mutant line (#44).

Valid results: `pass`, `fail`, `needs_human`
Valid methods: `visual`, `programmatic`, `both`, `none`

`observable` (default true) marks AC with a visible surface; an observable AC must be
`visual`/`both` with an on-disk `artifact` (>1KB, unique) or the witness gate blocks the
`review` flip. `observable:false` needs an `observable_reason` and is rejected on UI-sounding
AC. `pass`+`method:none` is banned. See `hooks/lib/verify-witness.js` and `lib/check.js` for the enforced rules.

---

## The Gate: `catalina check`, pre-push, audit

Rules in prompts only bind whoever has them loaded. The process is enforced in code, at the one
place every path to the default branch passes — so it binds people, Claude Code sessions, headless
builders and other agents alike.

**`catalina check <N>`** passes only when issue N's committed tracking files show: a Definition of
Done; AC; a Premortem with IDs (or `Trivial: <reason>`); `## Lessons applied`; a verification line
per AC and per premortem ID with real artifacts; every AC line naming the witnessed sha, with only
tracking files changed after it; and a **red-then-green proof run for real** — the issue's new or
changed tests copied onto a temp checkout of the merge-base (each as the issue last wrote it, even when a later
commit for another issue has rewritten it since) must fail there on an assertion, or
fail to load only because they import a module the change itself adds (any other load error isn't red), and pass at the commit. A diff that changes no code may record a
`red_green` exemption instead. Each changed test file is judged on its own: one that passes at the merge-base (its
tests pin a guard main already has) needs a `{"red_green":"mutant"}` line that names a test in it, and only then does
catalina replay mutant lines. One exception (#44): a changed test file that passes at the merge-base and whose every
test body matches a body at the merge-base (the matching below; a type annotation, an import or a mock factory changed
around the tests, as a dependency upgrade forces) makes no new claim, so it is support, not a proof subject, but only
when another changed test file in the same check fails at the base and passes at the commit, or a mutant line holds.
The check names each such file in a `note:` line. A diff whose only changed tests are body-unchanged still fails, and
a file with one changed body still needs its own proof. `tests` names test cases as `<file> > <describe…> > <title>`, the chain the runner's JSON
report gives, and each must be new or changed since the merge-base: its body (the call's arguments after the title,
with comments, whitespace, semicolons and trailing commas set aside) matches no test body in any test file at the
merge-base, so a reformat, a comment, a move (within the file or to another) or a rename (of the test, its describe or
its file) is no change. Each name must be a literal title that no other test could also report, or catalina can't tell
which one ran: a computed title (`test(name, …)`) could report any name, and a pattern title (`test.each(…)("adds %s",
…)`, `` test(`adds ${a}`, …) ``) any name its static parts allow, with any text in its gaps. A file alone isn't a
name. Every named test must pass in two fresh temp checkouts of the commit, and the two runs must agree on every
test: a flaky pair proves nothing, so it is refused and its verdict is never cached. In a third fresh checkout, with
the patch `git apply`d, every named test must fail on an assertion, not a crash, and at least half of the file's other
tests that pass without the patch must still pass with it, so the mutant broke one guard, not loading or everything.
Each run starts from a clean tree with no report file, so nothing one run leaves behind reaches the next. A crash is a
file that reports no test, a test it reported without the patch that is missing with it (the run ended early), a
failure with no failed test (a load error; jest marks the file failed whenever any test fails, so that alone isn't
one), or a test that failed because the code called `process.exit` (the refusal says how to prove an exit guard: spy
on `process.exit` in the test; it says so too when a file reports no test, which is how a real exit shows under
`node --test`). A runner ended by a signal gives no verdict and isn't cached, and a report with
failed tests from a run that exited 0 isn't the run's. A file with no other passing test can't show the mutant is
specific, so its mutant line is refused: add a test the mutant should leave alone. The patch is a plain file (not a
symlink or a directory, and not under a symlinked directory) under `.claude/tracking/issue-N/` (path relative to it,
or repo-relative), may change only `code_glob` files the merge-base tracks (never tests, test infrastructure,
tracking, symlinks, binary changes, other files, anything under `node_modules/`, ignored files or files the change
adds), and must apply and change a line. Test infrastructure is what the tests run on: any path under a `__mocks__/`,
`mocks/`, `test/`, `tests/`, `__tests__/`, `fixtures/`, `__fixtures__/`, `test-utils/` or `testutils/` directory, a
setup file (`*.setup.*`, `*-setup.*`, `setupTests.*` and other `setup<something>.js`/`.ts`, `global-setup.*`,
`globalSetup.*`; a plain `setup.ts` is code), a `test-utils.*`, `testUtils.*`, `test-helpers.*`, `*.mock(s).*`,
`*.fixture(s).*` or `*.helper(s).*` file, runner config (`vitest.config.*`, `vite.config.*`, `vitest.workspace.*`,
`jest.config.*`, …), and `test_helper_glob` in the config; a repo whose helpers live elsewhere lists them there. The
refusal names the file. The patch's added lines must not reach into the runner either: no import or require of
vitest, jest, `@jest/globals`, `node:test`, `assert`, chai, sinon, should or `@testing-library/jest-dom`; no
`beforeEach`, `afterEach`, `beforeAll`, `afterAll`, `onTest…` callback, `import.meta.vitest` or
`__vitest_worker__`; no `expect.`, `assert.`, `vi.` or `jest.` in code; and no runner global reached through
`globalThis`, by name or by string (`globalThis["expect"]`, `Object.defineProperty(globalThis, "it", …)`), since a
mutant that changes the runner can fail any test for a reason that isn't the guard. Mutant
lines need per-test results, so they work with `red_parser` vitest or jest only. Every mutant line must hold; each
verdict is cached by what the replay reads: the patch bytes, the blobs of the files it touches and of the named test
files, the named tests, the runner and the version of these rules, not the sha, so a tracking-only commit after the
witness still hits. When every
changed test file fails at the base, mutant lines are ignored; a mutant never rescues a load error, a timeout or a red
green run. A record written after its fix already merged (so the merge-base has
the fix) names `Red base: <sha>` in tracking.md; it counts only when it is the parent of the first
commit mentioning #N, else the check fails naming that parent. `--witness` runs the red proof and caches it (by base + test
blobs, in `${CATALINA_STATE_DIR:-~/.catalina-state}/<owner>__<name>/red-cache`, shared by every clone of the repo on the
box); every other caller reads the cache and runs only on a miss. `CATALINA_RED_CACHE` names another dir. A verdict in
the clone's own git dir, where they lived before, is still read.

A witnessed sha that left the history (the branch was rebased after the witness, or squash-merged) counts where a
commit carries its change: the same patch, or the witnessed commit three-way merged onto that commit's parent, with
differences only in files that are neither code nor tests (RELEASE_NOTES.md, docs), or in code or test files whose
conflicts were resolved by keeping both sides unchanged (#31). A code or test file resolved by hand to anything else
than the witnessed version is unwitnessed code, and the check names it.

**`hooks/pre-push`** (git, installed into the repo's hooks dir) gates pushes to the default branch:
- commits touching only `.claude/tracking/**` pass (spec, evidence, lessons);
- a commit with `Refs #N` (N ≥ `enforce_from`) needs issue N to pass `catalina check`;
- any other commit is a **quick task**: it passes unless it touches a `no_undo` path.

A merge done on GitHub (`gh pr merge`) runs no pre-push. For an agent that merges its own PRs, put
`bin/catalina-gh` ahead of the real `gh` on its PATH (a 3-line wrapper that sets `CATALINA_REAL_GH`):
every `gh pr merge` first runs `catalina gate` on the PR head, the same rule over the commits the
branch adds, and is refused in enforce mode (logged either way). `CATALINA_MERGE_ALLOW=1` merges anyway
and is recorded; the audit still flags the commit. `catalina gate <tip> --json` gives the same verdict
to any other tool. Other branches are never blocked. The config is read from the remote's default branch, never the
pushed branch, and `.catalina/**` is always `no_undo`, so a branch can't loosen its own gate.
`git push --no-verify` is refused in Claude Code sessions by the guardrail.

**`catalina audit`** re-checks the last 72 h of the default branch (statelessly) and files one
`catalina-unchecked` issue per commit that never passed — the backstop for merges done on GitHub
(`gh pr merge`), hooks skipped outside Claude Code, and private repos where GitHub can't require a
status check. Squash/merge commits are checked at their PR head, with the issue taken from the
message, PR body or branch name (`issue-N-…`). At most 5 issues a run, plus one summary. Run it
hourly from a cron, and in `/groom`.

**`.catalina/config.json`** (on the default branch):

```json
{
  "mode": "shadow",
  "enforce_from": 120,
  "no_undo": ["src/payments/**", "migrations/**", "src/lib/email/send*"],
  "test_glob": ["**/*.test.*"],
  "code_glob": ["src/**/*.{ts,tsx,js}"],
  "red_cmd": "npx vitest run {files} --reporter=json --outputFile={report}",
  "red_parser": "vitest",
  "red_setup": "cp -al \"$CATALINA_ROOT/node_modules\" node_modules",
  "red_timeout_s": 300,
  "red_pool": { "keep": ["node_modules"], "stamp": ["node_modules/.modules.yaml"] }
}
```

- `enforce_from`: the first issue number held to the full check. Older issues are legacy and are
  checked as quick tasks, so follow-up commits to them aren't blocked by old-format tracking files.
- `no_undo`: paths where a mistake can't be taken back (money, migrations, customer sends,
  tracking). Quick tasks never touch them; they always need an issue.
- `red_pool` (optional, off when absent): reuse one checkout per clone for the red proof instead of making a temp
  worktree and running `red_setup` for each. Without it a proof runs `red_setup` twice (three times for a mutant), and
  with a large `node_modules` that copy is most of the run. The checkout lives in
  `${CATALINA_STATE_DIR:-~/.catalina-state}/red-pool/<clone>/slot-N`. Between runs it is moved to the next ref with a
  forced checkout and a full clean (untracked and ignored files), sparing only the `keep` patterns (gitignore
  syntax): name what `red_setup` makes, nothing else. `red_setup` runs when a slot is built, and again when
  `red_setup`, `keep` or the content of a `stamp` file changes (paths in the project; name the file your package
  manager rewrites on install). Runs at the same time each take their own slot, up to 4; past that a run uses temp
  worktrees as before.
- `red_parser`: `vitest` / `jest` (JSON report at `{report}`), `node-test`, or `exit-code`
  (can't tell a load error from an assertion — use a real parser when one exists).

**Shadow first.** A new project starts at `"mode": "shadow"`: nothing is blocked. Every gate run (a push to
the default branch, a `gh pr merge` through `catalina-gh`), passing or would-block, is appended to one box-wide log,
`${CATALINA_STATE_DIR:-~/.catalina-state}/<owner>__<name>/gate.log`, whichever clone or worktree ran it.
`catalina audit --shadow-report` prints the runs, the would-blocks by day, and the commits that landed. It exits 1
when the log doesn't exist, or when commits landed in the window and no gate run was logged: the gate isn't running
where the merges happen. Switch to `"enforce"` once a few days show only real problems.

**Drift.** `install.sh` links hooks and commands to the Catalina checkout, so `git -C ~/.catalina
pull` updates every project. A project's own rules go in `.claude/catalina/<command>.local.md`,
pulled in at the command's `<!-- overlay -->` marker. `catalina doctor [--also <dir>]` lists any
copy that has drifted from the package.

### Writing a mutant patch

For a test that pins a guard main already has, so it can't fail before the change:

1. Find the guard: the line or branch in the code the test exists to protect (a try/catch, a check, a filter).
2. Break only that, in the code (never in the test, a mock, a setup file, a fixture or the runner config, and never by
   importing the test runner or an assertion library): delete the check, invert it, or return early. The smallest edit
   that a real regression would look like.
3. Run the test file. The test you're proving must fail on its assertion, and at least half of the other tests in the
   same file must still pass. If more than half fail, or the file doesn't load, or the run stops early, the mutant
   broke the module, not the guard: make it smaller. If the test still passes, it doesn't pin the guard: fix the test,
   not the mutant. If the file has no other test, add one the mutant should leave alone. If the guard is that the code
   doesn't exit, the regression calls `process.exit`, which the runner reports as a crash: have the test spy on it
   (`vi.spyOn(process, "exit")`, or `jest.spyOn`, made to throw or return) and assert it isn't called, so the mutant
   fails that assertion. The tests must give the same result every run: catalina runs them twice without the mutant
   and refuses a pair that disagrees.
4. Save it: `git diff -- <code files> > .claude/tracking/issue-N/evidence/<name>.patch`. Then restore the code
   (`git checkout -- <code files>`) and check `git status` is clean.
5. Add the line, naming the test the way the runner reports it, `<file> > <describe…> > <title>`:
   `{"red_green":"mutant","patch":"evidence/<name>.patch","tests":["src/x.test.ts > walk > skips an unreadable folder"],"reason":"walk() without its readdir try/catch"}`.
   One line per guard; a line may name several tests that the same mutant breaks.
6. Run `catalina check --witness N`: it replays every line and caches the verdict.

**What the check can't see.** The check catches honest but wrong mutant lines: a patch that breaks more than the
guard, a test that doesn't pin it, a run that proves nothing. It does not stop a hostile witness. The reviewer reads
every mutant patch (it is short by design, and commands/witness.md requires it) and asks whether it breaks the guard
the reason names, and nothing else. Out of scope, by name:

- **Padding (W04).** "At least half of the other tests still pass" counts tests, not what they check. A file padded
  with trivial tests (`test("t1", () => {})`) passes a mutant that breaks the whole module.
- **A test registered at run time (W06).** Code that calls `it(…)`, `test(…)` or `describe(…)` itself, or sets
  `test.skip`, adds or hides tests the static check doesn't see; the patch's text shows it.
- **A forged report (W07).** Each run deletes the report, starts from a fresh checkout and is refused when a signal
  ends it, and a report with failures from a run that exited 0 is refused. A mutant that writes a plausible report and
  lets the runner exit non-zero on its own is not caught.
- **A forged cache entry (F6).** A cached verdict lives in the box's state dir (or the git common dir). Whoever can
  write there can forge one, but they can also edit `lib/`.
- **What a run leaves in a kept path (`red_pool`).** A reused checkout is reset to the ref and cleaned of everything
  but the `keep` paths, so a file a run writes inside one (under `node_modules`, say) is there for the next run. A
  `red_setup` that hard-links or symlinks the project's `node_modules` already shares it the same way.
- **Obfuscated runner reach.** The check reads the patch's text; it doesn't trace what the code does. Not caught: a
  computed name (`require("vi" + "test")`, `globalThis[name]`), an alias (`const e = expect`), a bare `expect(…)`,
  `module.constructor._load`, a library it doesn't list (power-assert, `uvu/assert`, vitest-mock-extended), sniffing
  the runner (`process.env.JEST_WORKER_ID`, the stack), and a monkeypatch of something the test calls that isn't an
  assertion library.
- **Infrastructure names the list misses.** A helper outside the built-in names is code to the check: `spec/support/`,
  `src/testing/`, `__helpers__/`, `stubs/`, `fakes/`, `factories/`, `e2e/`, `*.stub.*`, `*.factory.*`,
  `babel.config.*`. A repo that keeps helpers there lists them in `test_helper_glob`.
- **A flaky test that agrees twice.** Two clean runs that agree prove the pair, not every run; a test that fails one
  run in three can still pass both.
- **A leftover worktree (P3).** A run killed with SIGKILL (or a machine that loses power) leaves its `catalina-red-*`
  worktree, with the patch applied, until the next run's sweep removes it. Normal runs and timeouts clean up.
- **Body comparison is by text.** A body that differs only in a way that doesn't matter (a variable name, quote style)
  is a change, and a new test whose body matches any old test's, in any file, is not.
- **Computed titles.** A computed title is treated as able to report any name, and a pattern title any name it could
  fill in, so a literal test that shares a name with one is refused even when the two never collide at run time. Give
  it a distinct literal title.
- **No other test.** A file whose only passing tests are the named ones is refused, even when the mutant is specific:
  nothing in the file shows it.

---

## Branching and Commits

Branch from `main` as `issue-{N}-brief-slug`.

Every commit on an `issue-*` branch MUST include `Refs #N`, `Closes #N`, `Fixes #N`, or `Resolves #N`. A `commit-msg` hook enforces this — commits without a ref are rejected.

This ensures git history auto-links to issues. To find all work for any issue: `git log --grep="#N"`.

---

## Decomposition: Trunk-First

When decomposing an epic into sub-issues, don't plan the full tree upfront. Create only 2-3 issues to the first proof point — maximum scope toward the biggest unknown.

**Proof point types:**
- Technical assumption (does this library/API support what we need?)
- Data dependency (does the schema match our expectations?)
- Design decision (approach A or B?)

After the proof point resolves: decompose the next 2-3 issues. If it fails: pivot, blast radius limited to 2-3 items.

**Epic distill at the boundary.** Once the 2–3 siblings toward a proof point are spec'd (before build),
`/distill --epic {N}` (Alexander) does a reductive pass over them — but because trunk-first deliberately
withholds the final shape, it only **simplifies** and **flags shared-shape candidates on a watchlist**
("revisit at the proof point / second real build"); it does NOT extract shared modules (that would couple
what a failed proof might pivot away from) and touches only `dev/design` siblings.

---

## Sub-Issue Quality Criteria

An issue that can't be definitively closed is a bad issue.

- **Title:** One verb, one outcome. If it needs "and", split it.
- **Scope:** Single deliverable. Not "add feature X and refactor Y."
- **Closability:** Can you write AC that prove this is done? If not, decompose further.

---

## Commands

| Command | Agent | Purpose |
|---------|-------|---------|
| `/foundation [tier]` | Chesterton | Lock day-zero decisions (see `reference/greenfield-foundations.md`) at project start |
| `/distill [--epic N]` | Alexander | Reductive pass: greenfield (whole plan, simplify/consolidate/extract) or `--epic N` (an epic's siblings at trunk-first — watchlist, not extract) |
| `/spec {N}` | Brunel + Chesterton | Produce tracking.md with DoD + AC + premortem |
| `/probe {topic}` | Darwin | Deep exploration before design |
| `/groom [N]` | — | Triage open issues, flag stale reviews (>2 days) |
| `/witness {N}` | Feynman | Self-verify AC, check premortem-vs-actual, capture visual evidence, label `review` |
| `/capture {N} {what}` | Brunel | Mid-flight spec update |
| `/observe {type} {text}` | Deming | Record observation on issue + epic (non-disruptive) |
| `/recall [N]` | Deming | Load past observations into context; after ship, write `## Lessons` |
| `catalina check <N> [--witness]` | — | The gate's check (see The Gate) |
| `catalina gate <tip> [--json]` | — | The push rule over a branch, before a GitHub merge |
| `catalina-gh` | — | A `gh` for merge bots: `gh pr merge` runs `catalina gate` first |
| `catalina audit [--dry-run] [--shadow-report]` | — | Re-check the default branch; file `catalina-unchecked` issues |
| `catalina recall --paths a,b [--epic E]` | — | Lessons from past tracking files that touched the same code |
| `catalina doctor [--also dir]` | — | List drifted copies of Catalina files |

---

## Guardrails

1. **Label lifecycle** — labels encode state transitions, managed by Claude
2. **Commit-msg hook** — rejects commits without issue refs on `issue-*` branches
3. **Witness is mandatory + enforced** — never skip `/witness`. Three layers run the same
   `catalina check`: `hooks/witness-gate.js` on the `dev/implement → review` flip, `hooks/pre-push`
   on every push to the default branch, and `catalina audit` over what landed anyway (see The Gate)
4. **Deming retro** — after every "ship it"/"go", run `/recall` to load observations, then review the cycle for process gaps. Compare the issue's `## Premortem` against what actually happened — flag each predicted failure as `accurate` (occurred + mitigation worked or didn't), `missed` (failure happened but wasn't predicted), or `overcautious` (predicted but never materialized). Recurring premortem misses or systemic overcaution warrant a rule change to CLAUDE.md.
5. **Stale review detection** — `/groom` flags issues in `review` for >2 days
6. **Never idle without handoff** — an agent ends a turn by handing off to the next agent,
   escalating via `AskUserQuestion`, or posting a completion report. A silent end is a stalled
   pipeline.
7. **Auto-handoff routing** — the pipeline self-routes green→ship-gate / red→loop until the same
   failure comes back twice (`catalina check` exit 3). `CATALINA_WITNESS_ALLOW` is never a loop
   exit; escalation to the human is.
8. **Hooks can't be skipped quietly** — the guardrail refuses `--no-verify` on push and commit;
   the audit catches anything that lands another way.

---

## Quick Tasks Escape Hatch

Not everything needs the full lifecycle. Small fixes (< ~2 files, clear requirements) skip issues entirely. "Just do X" and it gets done. No issue, no tracking.md, no witness.

The lifecycle exists to prevent mistakes on complex work, not to slow down obvious fixes.

---

## Adapted from

Wilsch AI Issue Lifecycle Router. Based on Michael Gerber's The E-Myth Revisited (Chapter 15) and operational refinement by Marius Wilsch.
