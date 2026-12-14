// `make ci-local`: run the Verify workflow's checks on this machine and record what ran.
//
// For a repository whose workflow cannot start, or a commit that has to be checked before a
// push. It clones the commit into a temporary folder, so it tests what is committed and nothing
// else, runs the workflow's commands in order, and writes a record under .ci-local/. The record
// names every step as passed, failed, or not run, and counts the tests that were skipped. A step
// that did not run never reads as passed. With --post it also sets a `ci-local` status on the
// commit on GitHub, beside the workflow's own.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { arch, platform, release, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const WORKFLOW = ".github/workflows/verify.yml";
export const RECORDS = ".ci-local";
// The port `make test` serves the built site on. A server already there would answer the
// tests with another checkout's pages.
export const PORT = 4321;

/**
 * The workflow's commands, in order. tests/ci-local.test.mjs fails when this list and the
 * workflow differ. `runner` marks a command that only prepares GitHub's machine, with the
 * reason it is not run here.
 */
export const STEPS = [
  { command: "npm ci" },
  {
    command: "command -v google-chrome >/dev/null || npx playwright install --with-deps chromium",
    runner: "It installs a browser on GitHub's machine. The browser tests here use this machine's Chrome.",
  },
  { command: "make verify" },
];

/** Every command a workflow file runs, in order. */
export function workflowCommands(text) {
  return [...text.matchAll(/^\s*(?:- )?run:\s*(.+)$/gm)].map((match) => match[1].trim());
}

/** The totals Node's test runner prints, summed over every run in the output. Null when there is none. */
export function counts(output) {
  const sum = { passed: 0, failed: 0, skipped: 0 };
  const names = { pass: "passed", fail: "failed", cancelled: "failed", skipped: "skipped", todo: "skipped" };
  let seen = false;
  for (const [, name, number] of output.matchAll(/^(?:#|ℹ) (pass|fail|cancelled|skipped|todo) (\d+)$/gm)) {
    sum[names[name]] += Number(number);
    seen = true;
  }
  return seen ? sum : null;
}

/**
 * Run the steps in order with `exec(command)`, which resolves to { exit, output, seconds }.
 * After a failure, every later step is marked not run.
 */
export async function run(steps, exec) {
  const results = [];
  let stopped = false;
  for (const step of steps) {
    if (step.runner) {
      results.push({ command: step.command, state: "not run", reason: step.runner });
    } else if (stopped) {
      results.push({ command: step.command, state: "not run", reason: "An earlier step failed." });
    } else {
      const { exit, output, seconds } = await exec(step.command);
      const tests = counts(output);
      const failed = exit !== 0 || (tests?.failed ?? 0) > 0;
      results.push({ command: step.command, state: failed ? "failed" : "passed", exit, seconds, ...(tests && { tests }) });
      stopped = failed;
    }
  }
  return results;
}

/** The record of one run. It passed only when no step failed and at least one step ran and passed. */
export function record({ commit, tree, uncommitted, machine, ranAt, steps }) {
  const failed = steps.some((step) => step.state === "failed");
  const passed = steps.some((step) => step.state === "passed");
  return {
    schema_version: 1,
    workflow: WORKFLOW,
    commit,
    tree,
    uncommitted,
    ran_at: ranAt,
    machine,
    steps,
    result: failed || !passed ? "failed" : "passed",
  };
}

const tally = (tests) => `${tests.passed} passed, ${tests.skipped} skipped, ${tests.failed} failed`;

/** The tests of every step, summed. Null when no step counted any. */
export function total(steps) {
  const counted = steps.filter((step) => step.tests);
  if (!counted.length) return null;
  const sum = { passed: 0, failed: 0, skipped: 0 };
  for (const { tests } of counted) for (const key of Object.keys(sum)) sum[key] += tests[key];
  return sum;
}

/** The record as Markdown, for a pull request or release notes. */
export function markdown(run) {
  const { machine } = run;
  const lines = [
    `### Local CI: ${run.result}`,
    "",
    `Commit \`${run.commit.slice(0, 7)}\`, tree \`${run.tree.slice(0, 7)}\`, run on ${run.ran_at.slice(0, 10)} (UTC) with Node ${machine.node} and npm ${machine.npm} on ${machine.os}.`,
    `The steps are the commands in \`${run.workflow}\`, run in a fresh clone of the commit. GitHub did not run them.`,
  ];
  if (run.uncommitted) lines.push("The checkout had uncommitted changes. They were not tested.");
  lines.push("", "| Step | State | Time | Tests |", "| --- | --- | --- | --- |");
  for (const step of run.steps) {
    const state = step.reason ? `${step.state}. ${step.reason}` : step.state;
    const time = step.seconds === undefined ? "" : `${Math.round(step.seconds)} s`;
    lines.push(`| \`${step.command.replaceAll("|", "\\|")}\` | ${state} | ${time} | ${step.tests ? tally(step.tests) : ""} |`);
  }
  return lines.join("\n") + "\n";
}

/** The commit status for a record: its state, and one line of at most 140 characters. */
export function status(run) {
  const tests = total(run.steps);
  const ran = run.steps.filter((step) => step.state !== "not run").length;
  const what = tests ? `${tally(tests)}.` : `${ran} of ${run.steps.length} steps ran.`;
  const line = `Run on ${run.machine.os} with Node ${run.machine.node}, not by GitHub. ${what}`;
  return { state: run.result === "passed" ? "success" : "failure", context: "ci-local", description: line.slice(0, 140) };
}

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const portIsBusy = (port) =>
  new Promise((resolve) => {
    const socket = connect({ port, host: "localhost" });
    socket.once("connect", () => (socket.destroy(), resolve(true)));
    socket.once("error", () => resolve(false));
  });

/** Run one command in `cwd`, showing its output as it comes and keeping a copy. */
function shell(cwd) {
  return (command) =>
    new Promise((resolve) => {
      const started = Date.now();
      let output = "";
      console.log(`\n$ ${command}`);
      const child = spawn("sh", ["-c", command], { cwd, env: { ...process.env, CI: "true" }, stdio: ["ignore", "pipe", "pipe"] });
      for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
        stream.on("data", (chunk) => ((output += chunk), out.write(chunk)));
      }
      child.on("close", (code) => resolve({ exit: code ?? 1, output, seconds: (Date.now() - started) / 1000 }));
    });
}

function post(root, run) {
  const remote = git(root, "remote", "get-url", "origin");
  const slug = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
  if (!slug) throw new Error(`The origin remote is ${remote}, which is not a GitHub repository. Nothing was posted.`);
  const { state, context, description } = status(run);
  execFileSync("gh", ["api", `repos/${slug}/statuses/${run.commit}`, "-f", `state=${state}`, "-f", `context=${context}`, "-f", `description=${description}`], { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`Posted the ${context} status (${state}) on ${run.commit.slice(0, 7)}.`);
}

async function main(root, args) {
  let commit, tree;
  try {
    commit = git(root, "rev-parse", "HEAD");
    tree = git(root, "rev-parse", "HEAD^{tree}");
  } catch {
    console.error("This folder is not a git checkout with a commit. ci-local tests a commit, so make one first.");
    return 2;
  }
  if (await portIsBusy(PORT)) {
    console.error(`Something is serving on port ${PORT}, and the browser tests would read its pages. Stop it, then run this again.`);
    return 2;
  }
  const uncommitted = git(root, "status", "--porcelain") !== "";
  if (uncommitted) console.log("This checkout has uncommitted changes. They are not tested; the commit is.");

  const folder = mkdtempSync(join(tmpdir(), "ci-local-"));
  const clone = join(folder, "checkout");
  let steps;
  try {
    git(root, "clone", "--quiet", "--no-hardlinks", root, clone);
    git(clone, "checkout", "--quiet", "--detach", commit);
    steps = await run(STEPS, shell(clone));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  const machine = {
    os: `${platform()} ${release()} ${arch()}`,
    node: process.version,
    npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
  };
  const result = record({ commit, tree, uncommitted, machine, ranAt: new Date().toISOString(), steps });
  mkdirSync(join(root, RECORDS), { recursive: true });
  writeFileSync(join(root, RECORDS, `${commit}.json`), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(join(root, RECORDS, `${commit}.md`), markdown(result));
  console.log(`\n${markdown(result)}\nSaved as ${RECORDS}/${commit}.md and .json.`);
  if (args.includes("--post")) {
    try {
      post(root, result);
    } catch (error) {
      console.error(`The status was not posted. ${error.message.split("\n")[0]} Push the commit and sign in with \`gh auth login\`, then run this again.`);
      return 2;
    }
  }
  return result.result === "passed" ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.cwd(), process.argv.slice(2)));
}
