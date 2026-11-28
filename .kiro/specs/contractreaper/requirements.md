# Requirements: ContractReaper

## Introduction

Money APIs break in ways happy-path tests don't catch: two requests pass the same balance check, a retried request applies twice, a transfer debits and never credits. These bugs live in the gaps between `await`s, so they show up in production and almost never in a test run.

ContractReaper turns the rules such an API never wrote down into approved, executable invariants. It forces the interleavings that break them and hands the developer, through Kiro, a reproducible failure and a bugfix spec.

## Requirement 1: Propose invariants from evidence

**User story:** As a developer, I want ContractReaper to propose the rules my API should keep, citing where each one comes from, so I don't have to write them from scratch.

1. WHEN the developer runs `analyse` THE SYSTEM SHALL read the target's OpenAPI file and record each piece of evidence with its file and line.
2. THE SYSTEM SHALL propose candidates only from a closed set of families: `non_negative_balance`, `idempotency`, `transfer_conservation`.
3. EACH candidate SHALL cite the evidence it is based on and carry a confidence of high, medium or low.
4. IF a proposed invariant does not parse against the DSL schema, including LLM output, THEN THE SYSTEM SHALL reject it.
5. WHEN `analyse` is re-run THE SYSTEM SHALL keep the approval status of invariants that have not changed.

## Requirement 2: A person approves what runs

**User story:** As a developer, I want to decide which rules are real before anything is tested, so the tool never acts on a guess.

1. THE SYSTEM SHALL run only invariants with status `approved`.
2. Approval SHALL be possible only through the CLI (`reaper approve`) or the dashboard. No MCP tool or agent SHALL approve, reject or edit an invariant.
3. WHEN asked to run an unapproved invariant THE SYSTEM SHALL refuse and say how to approve it.

## Requirement 3: Break approved invariants deterministically

**User story:** As a developer, I want every race that breaks a rule found and replayable, so I can trust the failure and confirm the fix.

1. WHEN a run starts THE SYSTEM SHALL turn each approved invariant into a property-based test whose async steps are released by a scheduler.
2. WHEN a violation is found THE SYSTEM SHALL shrink it to the smallest repro and replay it before reporting it.
3. EACH failure SHALL be saved with its seed and scheduler path, so replaying it reproduces the same interleaving byte for byte.
4. THE SYSTEM SHALL also report a real-HTTP burst rate on `127.0.0.1` as a realism figure. The burst SHALL NOT decide pass or fail.
5. IF a run exceeds 2 minutes or the target never answers THEN THE SYSTEM SHALL stop it and report `error`, not `violated`.
6. THE SYSTEM SHALL NOT send traffic beyond `127.0.0.1`, edit the target's source, or deploy anything.

## Requirement 4: Explain the failure

**User story:** As a developer, I want to see exactly what happened, so I can understand the bug without debugging it again.

1. EACH failure SHALL include the requests and responses, the order the async steps resolved in, the balance timeline, expected vs actual, and the cited evidence.
2. EACH run SHALL produce a Reaper Report in Markdown.
3. A run where every invariant held SHALL be described as "no violation was found in this run", never as proof of correctness.

## Requirement 5: Hand Kiro a bugfix spec

**User story:** As a developer using Kiro, I want each failure turned into a bugfix spec Kiro can work from, so the fix follows a reviewable plan.

1. WHEN asked to repair a failure THE SYSTEM SHALL write `.kiro/specs/fix-<invariant>/bugfix.md` and write nowhere else.
2. THE spec SHALL state current, expected and unchanged behaviour, the reproduction, the evidence, acceptance criteria and regression tests.
3. THE spec SHALL label its suggested fix as a hypothesis.
4. THE spec SHALL forbid weakening the invariant or removing the async step to make the test pass.

## Requirement 6: Confirm the fix

**User story:** As a developer, I want to replay the exact failure after a fix, so I know that interleaving is closed.

1. WHEN a failure is replayed THE SYSTEM SHALL load the target's current source in a fresh process and rerun the saved seed and path.
2. THE replay SHALL report green when the invariant holds and still failing when it does not.
3. `reaper ci` SHALL exit 1 on any violation or error, for hooks and CI.

## Requirement 7: Kiro integration

**User story:** As a Kiro user, I want ContractReaper inside my editor loop, so a broken rule is caught when I save, not when I ship.

1. THE SYSTEM SHALL expose an MCP server over stdio with exactly five tools: `get_project_summary`, `list_invariants`, `run_tests`, `get_failure_report`, `create_repair_spec`.
2. Errors SHALL come back as `{ error: { code, message, next } }`.
3. THE repo SHALL ship Kiro steering, a save hook that runs the invariants, a `reaper` agent limited to the repair loop, and the MCP config.

## Requirement 8: Show the loop

**User story:** As a judge or new user, I want to watch the whole loop in a browser without installing anything.

1. THE dashboard SHALL run analyse, approve, run, autopsy, repair spec and replay against the bundled Wallet API.
2. In sandbox mode THE server SHALL keep no state. The browser holds approvals.
3. Motion SHALL respect `prefers-reduced-motion`.
