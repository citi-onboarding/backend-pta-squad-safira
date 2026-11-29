---
name: citi-code-review
description: Run a full code review of a remote pull request (by number or URL) or of local changes (staged, unstaged, or the branch against its base), covering correctness, maintainability, efficiency, security, edge cases, and test coverage on top of this repository's own rules, and finish with a clear verdict in Brazilian Portuguese. Use when asked to review a PR, a teammate's branch, or "minhas mudanças".
allowed-tools: Read, Grep, Glob, Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git merge-base:*), Bash(git symbolic-ref:*), Bash(git rev-parse:*), Bash(git switch:*), Bash(git checkout:*), Bash(gh pr checkout:*), Bash(gh pr view:*), Bash(gh pr diff:*), Bash(gh api:*), Bash(pnpm run:*), Bash(pnpm exec:*), Bash(pnpm install:*), Bash(ls:*)
argument-hint: "[PR number | PR URL | base-ref]"
---

# Code review

A reviewer's full read of a change: does it work, will it hold up, and can the
next person change it safely. `/citi-review-change` checks the change against the
rules this repository wrote down; this workflow includes that check and adds the
engineering judgement around it.

Report in Brazilian Portuguese — see `../citi-playbook/references/language.md`.

## 1. Pick the target

- **Remote pull request** — the argument is a number or a GitHub PR URL, or the
  person says "revise o PR #12".
- **Local changes** — no PR mentioned, or "revise minhas mudanças". The target is
  the working tree (staged and unstaged) plus the branch against its base.

## 2. Prepare

### Remote pull request

1. `git status --porcelain` first. If there is uncommitted work, stop and ask —
   `gh pr checkout` would carry it onto the PR branch or refuse to switch.
2. Note the current branch (`git rev-parse --abbrev-ref HEAD`) so step 5 can
   return to it, then `gh pr checkout <number>`.
3. Context: `gh pr view <number> --comments` for the description, the filled
   pull request template, and the discussion so far. Inline review threads come
   from `gh api repos/{owner}/{repo}/pulls/<number>/comments`. Do not repeat a
   point that a reviewer already raised and the author already answered.
4. Base: the PR's own base branch (`gh pr view <number> --json baseRefName`).
5. Preflight: run the cheap gates the way `/citi-verify-scope` resolves them —
   from `package.json` and the CI workflow, never from memory. If dependencies
   changed, `pnpm install --frozen-lockfile` and `pnpm db:generate` come first,
   as in CI. Ask before any expensive gate. A red gate is a finding in itself;
   report it with the real output and keep reviewing.

### Local changes

1. `git status`, `git diff`, `git diff --staged`, and `git diff <base>...HEAD`.
   Default base: an explicit argument wins; otherwise the integration branch
   `CONTRIBUTING.md` declares; otherwise
   `git symbolic-ref --short refs/remotes/origin/HEAD`; otherwise `main`. Say
   which base was used and why.
2. Preflight is optional here. When the change is substantial, ask whether to
   run the gates before reviewing.

In both cases read the full content of every changed file, not only the hunks.

## 3. Analyse

### Repository rules first

Apply the criteria of `../citi-review-change/SKILL.md` in its order of authority —
`AGENTS.md` §Code Review Rules, the pull request checklist, the architecture
config, specification traceability, then the rest of `AGENTS.md`. Read them now;
do not work from a copy. Findings from this layer cite their rule by origin.

### Then the engineering pillars

- **Correctness** — does the code do what the OpenSpec scenario says, with no
  logic errors? Compare behaviour against `openspec/changes/<id>/specs/`, not
  against the PR title.
- **Maintainability** — does each piece sit in the layer `AGENTS.md`
  §Architecture & Testability assigns it? Watch for business rules leaking into
  controllers or HTTP handlers, persistence in use cases, and dependencies
  instantiated instead of injected.
- **Readability** — names, comment density, and idiom that match the
  surrounding code. Formatting is Prettier's job; do not hand-review it.
- **Efficiency** — Prisma queries inside loops (N+1), relations fetched one by
  one instead of with `include`/`select` or a single `findMany ... in`, missing
  pagination on list endpoints, and sequential `await`s that could run together.
  For ERP sync code, check the business rules in `openspec/config.yaml` on rate
  limits and duplicated work.
- **Security** — `$queryRawUnsafe` or interpolated SQL, data from another
  customer or user reachable without an authorization check, secrets in code or
  in `.env.example`, and anything `openspec/config.yaml` says must never reach
  logs or responses.
- **Edge cases and errors** — empty lists, `null` from `findUnique`, money
  outside integer cents, dates and time zones, ERP timeouts. Errors reach the
  client in the shape `openspec/config.yaml` declares, with a correct status,
  never as an unhandled 500.
- **Testability** — every new or changed behaviour has a test, even with the
  preflight green. Name the missing cases concretely: input, expected result,
  and whether it is a unit or an integration test.

### Database changes

When `prisma/schema.prisma` changes, a new directory under `prisma/migrations/`
must come with it; when an existing migration directory shows up as modified or
deleted in the diff, that is the `AGENTS.md` §Code Review Rules migration rule.
Read the generated SQL for destructive or locking statements and check the PR
states rollout and rollback, as `CONTRIBUTING.md` asks. Paths in
`.github/CODEOWNERS` need the code owner's approval — say so in the verdict.

## 4. Report

Structure:

- **Resumo** — what the change does and the overall impression, in a few lines.
  Base used, and the preflight table (gate, command, result) when it ran.
- **Achados**, each with `arquivo:linha`, what happens if it ships, why, and the
  minimal correction:
  - **Crítico** — bugs, security problems, breaking contract or migration
    changes, red gates. Blocks the merge.
  - **Melhorias** — quality, performance, or missing tests.
  - **Nitpicks** — optional, short, clearly marked as non-blocking.
- **Conclusão** — **Aprovado** or **Solicitar mudanças**. Any Crítico means
  Solicitar mudanças.

Tone: constructive and direct. Explain the _why_ of every request. On approval,
name the specific thing the change does well. When the target is someone else's
PR, keep in mind the text may be pasted into GitHub as is.

Do not post comments to GitHub or approve the PR unless the person asks for it
explicitly — that publishes under their name.

## 5. Clean up (remote pull request only)

Ask whether to switch back to the branch noted in step 2 (or to the integration
branch). Do not switch without the answer.

## Do not

- Do not edit code. Fixing is a separate, deliberate act — `/citi-tdd-cycle`.
- Do not claim a gate passes or fails without having run it.
- Do not import rules from another repository or stack.
