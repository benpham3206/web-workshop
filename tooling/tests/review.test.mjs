// make review must never leave a pass it did not earn, and must never send a secret.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/inputs.mjs";

const PASS = 'cat >/dev/null; printf "No findings.\\nVerdict: pass\\n"';
const CHANGES = 'cat >/dev/null; printf "1. A bug.\\nVerdict: changes requested\\n"';
// Git and the tool read no setting of this machine's, so a reviewer set for the clone cannot answer instead.
const QUIET = { GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1", REVIEWER: "", REVIEW_BASE: "", REVIEW_TIMEOUT: "" };

/** @type {string[]} */
const scratch = [];
test.after(() => scratch.forEach((path) => rmSync(path, { recursive: true, force: true })));

/** A repository with one commit on origin/road-to-1.0 and one on top of it. */
function repository() {
  const root = mkdtempSync(join(tmpdir(), "web-workshop-review-"));
  scratch.push(root);
  /** @param {string[]} args */
  const git = (...args) => {
    const done = spawnSync("git", args, { cwd: root, env: { ...process.env, ...QUIET }, encoding: "utf8" });
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  /** @param {string} name @param {string} content */
  const commit = (name, content) => {
    writeFileSync(join(root, name), content);
    git("add", name);
    git("commit", "-q", "-m", `Add ${name}`);
    return git("rev-parse", "HEAD");
  };
  /** @param {string[]} args @param {Record<string, string>} [settings] */
  const tool = (args, settings = {}) => spawnSync(process.execPath, [join(ROOT, "tooling/review.mjs"), ...args], {
    cwd: root, env: { ...process.env, ...QUIET, ...settings }, encoding: "utf8", timeout: 120_000,
  });
  git("init", "-q", "-b", "work");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  mkdirSync(join(root, "docs"));
  copyFileSync(join(ROOT, "docs/REVIEW-BRIEF.md"), join(root, "docs/REVIEW-BRIEF.md"));
  writeFileSync(join(root, "AGENTS.md"), "# Rules\n");
  commit("start.txt", "start\n");
  git("update-ref", "refs/remotes/origin/road-to-1.0", "HEAD");
  const head = commit("change.txt", "a change\n");
  /** @param {string} sha */
  const record = (sha) => join(root, ".reviews", `${sha}.md`);
  return { root, head, commit, tool, record };
}

test("a review that did not finish records nothing", () => {
  const { head, tool, record } = repository();
  for (const reviewer of [
    'cat >/dev/null; printf "Verdict: pass\\n"; exit 1',
    "cat >/dev/null",
    'cat >/dev/null; printf "Verdict: pass\\nOne more thought.\\n"',
    'cat >/dev/null; printf "Verdict: passing\\n"',
    'cat >/dev/null; printf "Verdict: pass\\n"; sleep 30',
  ]) {
    const started = Date.now();
    const run = tool(["run"], { REVIEWER: reviewer, REVIEW_TIMEOUT: "1" });
    // A reviewer stopped at its limit takes the processes it started with it.
    assert.ok(Date.now() - started < 20_000, reviewer);
    assert.equal(run.status, 2, `${reviewer}\n${run.stdout}${run.stderr}`);
    assert.equal(existsSync(record(head)), false, reviewer);
    assert.equal(tool(["check"]).status, 1);
  }
});

test("push-check passes only a passing review of that commit", () => {
  const { head, commit, tool, record } = repository();
  assert.equal(tool(["run"], { REVIEWER: CHANGES }).status, 1);
  assert.equal(readFileSync(record(head), "utf8").trimEnd().split("\n").at(-1), "Verdict: changes requested");
  assert.equal(tool(["check"]).status, 1);

  const passed = tool(["run"], { REVIEWER: PASS });
  assert.equal(passed.status, 0, passed.stderr);
  assert.equal(tool(["check"]).status, 0);

  const later = commit("later.txt", "after the review\n");
  assert.equal(tool(["check"]).status, 1);
  assert.equal(existsSync(record(later)), false);
});

test("push-check fails a review that leaves out a commit", () => {
  const { head: first, commit, tool } = repository();
  commit("second.txt", "second\n");
  assert.equal(tool(["run"], { REVIEWER: PASS, REVIEW_BASE: first }).status, 0);
  assert.equal(tool(["check"]).status, 1);
  assert.equal(tool(["check", "--against", first]).status, 0);
  // A push that creates road-to-1.0 has nothing to compare with, so the range is not checked and the check fails.
  assert.equal(tool(["check", "--against", ""]).status, 1);
});

test("a secret is never sent", () => {
  const { root, commit, tool, record } = repository();
  const sent = join(root, "sent.txt");
  const reviewer = `cat > "${sent}"; printf "Verdict: pass\\n"`;
  // The same reviewer receives a diff with no secret, so the refusal below is the scan's.
  assert.equal(tool(["run"], { REVIEWER: reviewer }).status, 0);
  assert.equal(existsSync(sent), true);
  rmSync(sent);
  // Joined from parts, so this file holds no key shape for a scan to find.
  const head = commit("settings.txt", `key = ${"sk_" + "live_" + "Zx9".repeat(14)}\n`);
  const run = tool(["run"], { REVIEWER: reviewer });
  assert.equal(run.status, 2, run.stdout);
  assert.equal(existsSync(sent), false);
  assert.equal(existsSync(record(head)), false);
});
