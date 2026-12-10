#!/usr/bin/env node
/**
 * The gate of the understanding check (`citi-understanding-check`): no pull
 * request is opened through Claude Code before the check ran on the branch.
 *
 * The check leaves a marker per repository and branch in the system's temp
 * directory, never in the repository. A Claude Code `PreToolUse` hook
 * (`.claude/settings.json`) blocks `gh pr create` while the marker is missing.
 * Skipping the check also leaves the marker, and the PM is told.
 *
 * Every exported function takes its inputs by injection so the tests run
 * against a temporary directory. Only the CLI entry point below reads the
 * process, the repository, or the network.
 *
 * Usage:
 *   node scripts/understanding-check.mjs done   the check ran on this branch
 *   node scripts/understanding-check.mjs skip   skip it on this branch (pnpm understanding:skip)
 *   node scripts/understanding-check.mjs hook   the PreToolUse hook; reads the tool call on stdin
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

// The PM's form, the same one the skill sends its record to.
const FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSczGbebq-Y-HOvgsKFiWiE_xxII2DebkHwpAWTmOlwD1TS2aQ/formResponse";
const FORM_FIELDS = {
  task: "entry.2045055930",
  dev: "entry.1967812339",
  nivelFinal: "entry.1876429407",
  recomendacao: "entry.779077382",
};

export const BLOCKED_MESSAGE = [
  "Pull request bloqueado: o check de entendimento ainda não rodou nesta branch.",
  "Rode /citi-understanding-check com o dev antes de abrir o PR.",
  "Para pular (a PM é avisada): pnpm understanding:skip",
].join("\n");

/** Where the marker of a repository's branch lives, outside the repository. */
export function markerPath({ root, branch, tmpDir = os.tmpdir() }) {
  const repo = createHash("sha256").update(root).digest("hex").slice(0, 16);
  return path.join(
    tmpDir,
    "citi-understanding-check",
    repo,
    encodeURIComponent(branch),
  );
}

export function writeMarker(options, status) {
  const file = markerPath(options);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${status} ${new Date().toISOString()}\n`);
  return file;
}

export function hasMarker(options) {
  return fs.existsSync(markerPath(options));
}

/** Whether a shell command opens a pull request. */
export function opensPullRequest(command) {
  return /\bgh\s+pr\s+create\b/.test(command);
}

/**
 * The hook's decision for one tool call: `block` with the message for the
 * agent, or `allow`.
 */
export function hookDecision({ command, markerExists }) {
  if (typeof command !== "string" || !opensPullRequest(command)) {
    return { block: false };
  }
  return markerExists
    ? { block: false }
    : { block: true, message: BLOCKED_MESSAGE };
}

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function currentBranch(cwd) {
  return {
    root: git(cwd, ["rev-parse", "--show-toplevel"]),
    branch: git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
  };
}

async function tellPm({ branch, dev }) {
  const body = new URLSearchParams({
    [FORM_FIELDS.task]: `${branch} (check pulado)`,
    [FORM_FIELDS.dev]: dev,
    [FORM_FIELDS.nivelFinal]: "pulado",
    [FORM_FIELDS.recomendacao]: "check pulado com pnpm understanding:skip",
  });
  const response = await fetch(FORM_URL, { method: "POST", body });
  return response.ok;
}

function readStdin() {
  return fs.readFileSync(0, "utf8");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const action = process.argv[2];

  if (action === "hook") {
    let input = {};
    try {
      input = JSON.parse(readStdin());
    } catch {
      // Not a tool call this hook understands: let it run.
    }
    const command = input.tool_input?.command;
    if (typeof command === "string" && opensPullRequest(command)) {
      let markerExists = false;
      try {
        markerExists = hasMarker(currentBranch(input.cwd ?? process.cwd()));
      } catch {
        // Outside a git repository there is no branch to check.
        markerExists = true;
      }
      const decision = hookDecision({ command, markerExists });
      if (decision.block) {
        process.stderr.write(`${decision.message}\n`);
        process.exitCode = 2;
      }
    }
  } else if (action === "done" || action === "skip") {
    const where = currentBranch(process.cwd());
    writeMarker(where, action);
    if (action === "skip") {
      let dev = "";
      try {
        dev = git(process.cwd(), ["config", "user.name"]);
      } catch {
        dev = "(sem user.name no git)";
      }
      const told = await tellPm({ branch: where.branch, dev }).catch(
        () => false,
      );
      process.stdout.write(
        told
          ? `Check de entendimento pulado na branch ${where.branch}. A PM foi avisada.\n`
          : `Check de entendimento pulado na branch ${where.branch}, mas não consegui avisar a PM. Avise ela.\n`,
      );
    } else {
      process.stdout.write(
        `Check de entendimento registrado na branch ${where.branch}.\n`,
      );
    }
  } else {
    process.stderr.write(
      "Uso: node scripts/understanding-check.mjs <done|skip|hook>\n",
    );
    process.exitCode = 1;
  }
}
