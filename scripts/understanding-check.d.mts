/**
 * Ambient type declarations for `understanding-check.mjs`, consumed from a
 * TypeScript test file (see `check-agent-skills.d.mts` for why the script
 * stays plain JavaScript).
 */

export interface MarkerOptions {
  root: string;
  branch: string;
  tmpDir?: string;
}

export type HookDecision = { block: false } | { block: true; message: string };

export const BLOCKED_MESSAGE: string;
export function markerPath(options: MarkerOptions): string;
export function writeMarker(
  options: MarkerOptions,
  status: "done" | "skip",
): string;
export function hasMarker(options: MarkerOptions): boolean;
export function opensPullRequest(command: string): boolean;
export function hookDecision(input: {
  command: unknown;
  markerExists: boolean;
}): HookDecision;
