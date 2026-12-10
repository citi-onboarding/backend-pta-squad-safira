import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  BLOCKED_MESSAGE,
  hasMarker,
  hookDecision,
  markerPath,
  opensPullRequest,
  writeMarker,
} from "../../scripts/understanding-check.mjs";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "understanding-check-"));
}

describe("opensPullRequest", () => {
  it.each([
    "gh pr create --base develop --fill",
    "cd web && gh  pr   create -t x",
  ])("sees a pull request in %j", (command) => {
    expect(opensPullRequest(command)).toBe(true);
  });

  it.each(["gh pr view 40", "gh pr list", "git push", "echo pr create"])(
    "ignores %j",
    (command) => {
      expect(opensPullRequest(command)).toBe(false);
    },
  );
});

describe("hookDecision", () => {
  it("blocks a pull request before the check", () => {
    expect(
      hookDecision({ command: "gh pr create", markerExists: false }),
    ).toEqual({ block: true, message: BLOCKED_MESSAGE });
  });

  it("lets a pull request through after the check or the skip", () => {
    expect(
      hookDecision({ command: "gh pr create", markerExists: true }),
    ).toEqual({ block: false });
  });

  it("never blocks other commands", () => {
    expect(
      hookDecision({ command: "pnpm verify", markerExists: false }),
    ).toEqual({ block: false });
    expect(hookDecision({ command: undefined, markerExists: false })).toEqual({
      block: false,
    });
  });

  it("names the check and the skip command", () => {
    expect(BLOCKED_MESSAGE).toContain("/citi-understanding-check");
    expect(BLOCKED_MESSAGE).toContain("pnpm understanding:skip");
  });
});

describe("marker", () => {
  it("is kept per repository and branch, outside the repository", () => {
    const tmpDir = tempDir();
    const options = { root: "/repo/a", branch: "feat/x", tmpDir };

    expect(hasMarker(options)).toBe(false);
    writeMarker(options, "done");

    expect(hasMarker(options)).toBe(true);
    expect(hasMarker({ ...options, branch: "feat/y" })).toBe(false);
    expect(hasMarker({ ...options, root: "/repo/b" })).toBe(false);
    expect(markerPath(options).startsWith(tmpDir)).toBe(true);
  });

  it("records whether the check ran or was skipped", () => {
    const tmpDir = tempDir();
    const file = writeMarker({ root: "/repo", branch: "main", tmpDir }, "skip");

    expect(fs.readFileSync(file, "utf8")).toMatch(/^skip /);
  });
});
