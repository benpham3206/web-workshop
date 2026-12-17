// `make ci-local`: run the Verify workflow's checks on this machine and record what ran.
//
// For a repository whose workflow cannot start, or a commit that has to be checked before a
// push. It clones the commit into a temporary folder, so it tests what is committed and nothing
// else, runs the workflow's commands in order, and writes a record under .ci-local/. The record
// names every step as passed, failed, or not run, counts the tests that were skipped, and lists
// how this machine differs from the workflow's. A step that did not run never reads as passed.
// With --browsers it also runs the browser tests in WebKit and Firefox, which the workflow does
// not. With --post it also leaves the record as a comment on the commit on GitHub. It sets no status,
// because a status would read as a check that passed, and this is the author's own run. Each run
// with --post leaves a new comment, so the commit keeps every record.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { arch, platform, release, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { found, heading, read, said } from "./checks.mjs";

/**
 * @typedef {object} Step one command of the run, with the fields `STEPS` below describes
 * @property {string} command
 * @property {string} [runner]
 * @property {string} [option]
 * @property {string} [unasked]
 * @property {boolean} [tests]
 * @property {string[]} [engines]
 */
/** @typedef {{ passed: number, failed: number, skipped: number }} Counts */
/** @typedef {{ command: string, state: "passed" | "failed" | "not run", reason?: string, exit?: number, seconds?: number, tests?: Counts }} StepResult */
/** @typedef {{ exit: number, output: string, seconds: number }} Ran what one command gave back */
/** @typedef {{ os: string, node: string, npm: string }} Machine */
/** @import { Off } from "./checks.mjs" */
/**
 * @typedef {object} RunRecord
 * @property {number} schema_version
 * @property {string} workflow
 * @property {string} commit
 * @property {string} tree
 * @property {boolean} uncommitted
 * @property {string} ran_at
 * @property {Machine} machine
 * @property {string[]} differs
 * @property {StepResult[]} steps
 * @property {Off[]} checks_off the checks product.json turns off, with what each one's test found in this run
 * @property {"passed" | "failed"} result
 */

export const WORKFLOW = ".github/workflows/verify.yml";
export const RECORDS = ".ci-local";

/**
 * The workflow's commands, in order, then the steps this machine adds when asked. `runner` marks
 * a command that only prepares GitHub's machine, with the reason it is not run here. `tests` marks
 * a step that must run tests: with none counted, it fails. `option` marks a step the workflow does
 * not run, which runs only when asked for, and `unasked` says how to ask. `engines` names the
 * browsers a step must run tests in, each under the heading `make test-browsers` prints for it.
 * @type {Step[]}
 */
export const STEPS = [
  { command: "npm ci" },
  {
    command: "command -v google-chrome >/dev/null || npx playwright install --with-deps chromium",
    runner: "It installs a browser on GitHub's machine. The browser tests here use this machine's Chrome.",
  },
  {
    command: "npx playwright install --with-deps webkit",
    runner: "It installs Safari's engine on GitHub's machine. The local first paint test uses the WebKit from `npx playwright install webkit`.",
  },
  { command: "make verify ALL=1", tests: true },
  {
    command: "make test-browsers", tests: true, option: "browsers", engines: ["webkit", "firefox"],
    unasked: "Pass BROWSERS=1 to run it. It runs the browser tests in WebKit and Firefox, which `npx playwright install webkit firefox` downloads.",
  },
];

// The workshop workflow runs these parts side by side. A local record runs those same commands in
// one checkout and asks for fresh results. A generated site ships the single-job workflow instead.
export const WORKSHOP_PARTS = ["example", "factory", "colors", "dew", "world", "smallest"];
/** @type {Step[]} */
const WORKSHOP_STEPS = [
  ...STEPS.slice(0, 3),
  { command: "make lint-ci" },
  ...WORKSHOP_PARTS.map((part) => ({ command: `make ci-${part}`, tests: true })),
  STEPS[STEPS.length - 1],
];

// The workflow file these steps were read from. A step list cannot show a changed `env`, Node
// version, or setup action, so tests/ci-local.test.mjs fails on any edit to the workflow. Read
// the edit, bring STEPS and `differences` in line with it, then put the new hash here.
export const WORKFLOW_SHA256 = "f38242e4709c09b9c0bf8e9f65d7461dcd532a8ad4b52adfd54129ca89a5a080";
export const WORKSHOP_WORKFLOW_SHA256 = "92c77f09c8188a0fa6a4c57238f2f192bb73abc7e379eced7fcf84a2c3142a5a";

export const sha256 = (/** @type {string} */ text) => createHash("sha256").update(text).digest("hex");

/**
 * Every command a workflow file runs, in order.
 * @param {string} text
 */
export function workflowCommands(text) {
  return [...text.matchAll(/^\s*(?:- )?run:\s*(.+)$/gm)].map((match) => match[1].trim());
}

const SUMMARY = /^(#|ℹ) tests (\d+)\n\1 suites \d+\n\1 pass (\d+)\n\1 fail (\d+)\n\1 cancelled (\d+)\n\1 skipped (\d+)\n\1 todo (\d+)\n\1 duration_ms /gm;

/**
 * The totals from each summary Node's test runner prints, summed over every run in the output.
 * Only a whole summary whose parts add up to its total counts, so a line a test prints cannot
 * add to them. Null when there is no such summary.
 * @param {string} output
 * @returns {Counts | null}
 */
export function counts(output) {
  const sum = { passed: 0, failed: 0, skipped: 0 };
  let seen = false;
  for (const [, , tests, pass, fail, cancelled, skipped, todo] of output.matchAll(SUMMARY)) {
    const parts = [pass, fail, cancelled, skipped, todo].map(Number);
    if (parts.reduce((total, part) => total + part, 0) !== Number(tests)) return null;
    sum.passed += parts[0];
    sum.failed += parts[1] + parts[2];
    sum.skipped += parts[3] + parts[4];
    seen = true;
  }
  return seen ? sum : null;
}

/**
 * The engines with no test that ran under their heading, or with more than one heading. One engine's
 * tests cannot stand in for another's.
 * @param {string} output
 * @param {string[]} engines
 */
export function missingEngines(output, engines) {
  const parts = output.split(/^== The browser tests in (\w+)$/m);
  return engines.filter((engine) => {
    const bodies = parts.filter((_, index) => index % 2 === 0 && parts[index - 1] === engine);
    const tests = bodies.length === 1 ? counts(bodies[0]) : null;
    return !(tests && tests.passed + tests.failed > 0);
  });
}

/**
 * Run the steps in order with `exec(command)`, which resolves to { exit, output, seconds }.
 * A step whose option is not in `asked`, and every step after a failure, is marked not run.
 * A step that must run tests fails when none passed or failed, or when one of its engines ran none.
 * @param {Step[]} steps
 * @param {(command: string) => Promise<Ran>} exec
 * @param {string[]} [asked]
 */
export async function run(steps, exec, asked = []) {
  /** @type {StepResult[]} */
  const results = [];
  let stopped = false;
  for (const step of steps) {
    if (step.runner) {
      results.push({ command: step.command, state: "not run", reason: step.runner });
    } else if (step.option && !asked.includes(step.option)) {
      results.push({ command: step.command, state: "not run", reason: step.unasked });
    } else if (stopped) {
      results.push({ command: step.command, state: "not run", reason: "An earlier step failed." });
    } else {
      const { exit, output, seconds } = await exec(step.command);
      const tests = counts(output);
      const idle = Boolean(step.tests) && !(tests && tests.passed + tests.failed > 0);
      const absent = step.engines ? missingEngines(output, step.engines) : [];
      const failed = exit !== 0 || (tests?.failed ?? 0) > 0 || idle || absent.length > 0;
      results.push({
        command: step.command,
        state: failed ? "failed" : "passed",
        ...(idle && exit === 0 && { reason: "It ran no tests, or printed no count of them." }),
        ...(!idle && absent.length > 0 && exit === 0 && { reason: `It ran no tests in ${absent.join(" or ")}, or ran that engine more than once.` }),
        exit,
        seconds,
        ...(tests && { tests }),
      });
      stopped = failed;
    }
  }
  return results;
}

/**
 * How this machine differs from the one the workflow asks for, one sentence each.
 * @param {string} workflow
 * @param {string | null} pinnedNode
 * @param {{ os: string, node: string }} machine
 */
export function differences(workflow, pinnedNode, machine) {
  /** @type {string[]} */
  const found = [];
  const runner = workflow.match(/^\s*runs-on:\s*(\S+)/m)?.[1];
  /** @type {Record<string, string>} */
  const systems = { ubuntu: "linux", macos: "darwin", windows: "win32" };
  const system = systems[runner?.split("-")[0] ?? ""];
  if (runner && !machine.os.startsWith(`${system} `)) found.push(`The workflow runs on ${runner}. This ran on ${machine.os}.`);
  const node = machine.node.replace(/^v/, "");
  if (pinnedNode && node !== pinnedNode) found.push(`The workflow uses Node ${pinnedNode} from .nvmrc. This ran on Node ${node}.`);
  return found;
}

/**
 * The record of one run. It passed only when no step failed and at least one step passed.
 * @param {{ commit: string, tree: string, uncommitted: boolean, machine: Machine, ranAt: string, steps: StepResult[], differs?: string[], checksOff?: Off[] }} run
 * @returns {RunRecord}
 */
export function record({ commit, tree, uncommitted, machine, ranAt, steps, differs = [], checksOff = [] }) {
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
    differs,
    steps,
    checks_off: checksOff,
    result: failed || !passed ? "failed" : "passed",
  };
}

const tally = (/** @type {Counts} */ tests) => `${tests.passed} passed, ${tests.skipped} skipped, ${tests.failed} failed`;

/**
 * "1 of 3 steps not run", or an empty string when every step ran.
 * @param {StepResult[]} steps
 */
export function unrun(steps) {
  const count = steps.filter((step) => step.state === "not run").length;
  return count ? `${count} of ${steps.length} steps not run` : "";
}

/**
 * The record as Markdown, for a pull request or release notes.
 * @param {RunRecord} run
 */
export function markdown(run) {
  const { machine } = run;
  const left = unrun(run.steps);
  const lines = [
    `### Local CI: ${run.result}${left ? `, ${left}` : ""}`,
    "",
    `Commit \`${run.commit.slice(0, 7)}\`, tree \`${run.tree.slice(0, 7)}\`, run on ${run.ran_at.slice(0, 10)} (UTC) with Node ${machine.node} and npm ${machine.npm} on ${machine.os}.`,
    `The steps are the commands in \`${run.workflow}\`, run in a fresh clone of the commit. GitHub did not run them.`,
    ...run.differs,
  ];
  if (run.uncommitted) lines.push("The checkout had uncommitted changes. They were not tested.");
  lines.push("", "| Step | State | Time | Tests |", "| --- | --- | --- | --- |");
  for (const step of run.steps) {
    const state = step.reason ? `${step.state}. ${step.reason}` : step.state;
    const time = step.seconds === undefined ? "" : `${Math.round(step.seconds)} s`;
    lines.push(`| \`${step.command.replaceAll("|", "\\|")}\` | ${state} | ${time} | ${step.tests ? tally(step.tests) : ""} |`);
  }
  // A run that skipped a check on a builder's word says so, so a pull request never reads as if every check held.
  if (run.checks_off.length) {
    lines.push("", heading(run.checks_off.length), "");
    for (const check of run.checks_off) lines.push(`- \`${check.id}\`: ${check.why} ${said(check)}`);
  }
  return lines.join("\n") + "\n";
}

/**
 * The `gh` arguments that leave a record on its commit as a comment. A record is never a status
 * or a check run, so nothing on GitHub shows it as a check that passed and no ruleset can require it.
 * @param {RunRecord} run
 * @param {string} name the repository's owner/name
 */
export function posting(run, name) {
  return ["api", `repos/${name}/commits/${run.commit}/comments`, "-f", `body=${markdown(run)}`];
}

/**
 * The owner/name of a GitHub remote, or null. The address is never printed, because it can hold a token.
 * @param {string} remote
 */
export function slug(remote) {
  return remote.match(/^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? null;
}

const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/**
 * Why ci-local cannot start in this folder, or null.
 * @param {string} root
 */
export function refusal(root) {
  try {
    git(root, "rev-parse", "HEAD^{tree}");
  } catch {
    return "This folder is not a git checkout with a commit. ci-local tests a commit, so make one first.";
  }
  return null;
}

/**
 * Run one command in `cwd`, showing its output as it comes and keeping a copy.
 * @param {string} cwd
 * @returns {(command: string) => Promise<Ran>}
 */
function shell(cwd, workshop = false) {
  // The workflow sets CI. Make's own variables are dropped so `make ci-local POST=1` does not
  // hand POST to the `make verify` it runs.
  const env = { ...process.env };
  for (const name of ["MAKEFLAGS", "MFLAGS", "MAKELEVEL"]) delete env[name];
  return (command) =>
    new Promise((resolve) => {
      const started = Date.now();
      let output = "";
      console.log(`\n$ ${command}`);
      const child = spawn("sh", ["-c", command], {
        cwd, env: { ...env, CI: "true", ...(workshop && { AGAIN: "1" }) }, stdio: ["ignore", "pipe", "pipe"],
      });
      for (const [stream, out] of /** @type {const} */ ([[child.stdout, process.stdout], [child.stderr, process.stderr]])) {
        stream.on("data", (chunk) => ((output += chunk), out.write(chunk)));
      }
      child.on("close", (code) => resolve({ exit: code ?? 1, output, seconds: (Date.now() - started) / 1000 }));
    });
}

/**
 * @param {string} root
 * @param {RunRecord} run
 */
function post(root, run) {
  const name = slug(git(root, "remote", "get-url", "origin"));
  if (!name) throw new Error("The origin remote is not a GitHub repository.");
  execFileSync("gh", posting(run, name), { stdio: ["ignore", "ignore", "inherit"] });
  console.log(`Posted the record as a comment on ${run.commit.slice(0, 7)}. It sets no check.`);
}

/**
 * @param {string} root
 * @param {string[]} args
 */
async function main(root, args) {
  const reason = refusal(root);
  if (reason) {
    console.error(reason);
    return 2;
  }
  const commit = git(root, "rev-parse", "HEAD");
  const tree = git(root, "rev-parse", "HEAD^{tree}");
  const uncommitted = git(root, "status", "--porcelain") !== "";
  if (uncommitted) console.log("This checkout has uncommitted changes. They are not tested; the commit is.");

  const folder = mkdtempSync(join(tmpdir(), "ci-local-"));
  const clone = join(folder, "checkout");
  const clear = () => rmSync(folder, { recursive: true, force: true });
  // Node skips `finally` when it is interrupted, and the clone holds a whole node_modules.
  const interrupted = () => (clear(), process.exit(130));
  process.once("SIGINT", interrupted);
  /** @type {StepResult[]} */
  let steps;
  /** @type {string} */
  let workflow;
  /** @type {string | null} */
  let pinnedNode;
  /** @type {Off[]} */
  let checksOff;
  try {
    git(root, "clone", "--quiet", "--no-hardlinks", root, clone);
    git(clone, "checkout", "--quiet", "--detach", commit);
    workflow = readFileSync(join(clone, WORKFLOW), "utf8");
    pinnedNode = existsSync(join(clone, ".nvmrc")) ? readFileSync(join(clone, ".nvmrc"), "utf8").trim() : null;
    const workshop = existsSync(join(clone, "tooling/factory.mk"));
    steps = await run(workshop ? WORKSHOP_STEPS : STEPS, shell(clone, workshop), args.includes("--browsers") ? ["browsers"] : []);
    // What the run found is in the clone's records, which are removed with the clone.
    checksOff = found(clone, read(clone).off);
  } finally {
    process.off("SIGINT", interrupted);
    clear();
  }

  const machine = {
    os: `${platform()} ${release()} ${arch()}`,
    node: process.version,
    npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
  };
  const result = record({ commit, tree, uncommitted, machine, ranAt: new Date().toISOString(), steps, differs: differences(workflow, pinnedNode, machine), checksOff });
  mkdirSync(join(root, RECORDS), { recursive: true });
  writeFileSync(join(root, RECORDS, `${commit}.json`), JSON.stringify(result, null, 2) + "\n");
  writeFileSync(join(root, RECORDS, `${commit}.md`), markdown(result));
  const directory = join(root, RECORDS);
  const earlier = readdirSync(directory).filter((name) => /^[a-f0-9]{40}\.json$/.test(name) && name !== `${commit}.json`)
    .map((name) => ({ name, time: statSync(join(directory, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);
  for (const { name } of earlier.slice(2)) {
    rmSync(join(directory, name), { force: true });
    rmSync(join(directory, name.replace(/\.json$/, ".md")), { force: true });
  }
  console.log(`\n${markdown(result)}\nSaved as ${RECORDS}/${commit}.md and .json.`);
  if (args.includes("--post")) {
    try {
      post(root, result);
    } catch (error) {
      console.error(`The record was not posted. ${/** @type {Error} */ (error).message.split("\n")[0]} Push the commit and sign in with \`gh auth login\`, then run this again.`);
      return 2;
    }
  }
  return result.result === "passed" ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.cwd(), process.argv.slice(2)));
}
