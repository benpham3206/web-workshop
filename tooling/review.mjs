// `make review`: have a second model read the commits that are not pushed yet, and check that review before a push.
//
//   node tooling/review.mjs run              make review
//   node tooling/review.mjs check [COMMIT]   make push-check, for HEAD when no commit is named
//   node tooling/review.mjs install-hook     make hooks
//
// `run` sends docs/REVIEW-BRIEF.md, AGENTS.md, the commit messages, and the diff to the reviewer on stdin, and writes
// what the reviewer prints to .reviews/<commit>.md. The reviewer is the command in REVIEWER, or else in
// `git config workshop.reviewer`. A review that did not finish writes nothing, so it can never read as a pass.
// Exit status: 0 for a passing review, 1 for a review that asks for changes or a failed check, and 2 when nothing
// was sent or nothing was recorded. It uses Node's own modules only, so it runs before `npm ci`.
import { spawn, spawnSync } from "node:child_process";
import { accessSync, chmodSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";

const BRIEF = "docs/REVIEW-BRIEF.md";
const RULES = "AGENTS.md";
const REVIEWS = ".reviews";
const HOOK = "tooling/pre-push.sh";
const HOOK_MARK = "# web-workshop review hook";
const INTEGRATION = "origin/road-to-1.0";
const TIMEOUT = 1200;
// The two reviewers this Mac has. Codex's line is written from `codex exec --help` (codex-cli 0.177.4) and has not
// run here. Claude's ran on 2026-12-16 with claude 2.1.348, with --model haiku in place of opus. Its --safe-mode leaves out CLAUDE.md, hooks, and MCP
// servers, so the reviewer sees only what make review sends, and --tools lets it read files and change none.
/** @type {Record<string, string>} */
const REVIEWERS = {
  codex: "codex exec -m gpt-6.2-sol -s read-only --ephemeral --color never -",
  claude: "claude -p --safe-mode --model opus --no-session-persistence --tools=Read,Grep,Glob",
};
const VERDICT = /^[*_`\s]*verdict:[*_`\s]*(pass|changes requested)[*_`.\s]*$/i;

// The shapes of keys their vendors say to keep on a server, and the names of secret and signing files. This repository
// had no secret scan to reuse, so these are copied from app-workshop's tooling/readiness.py, which names the vendor
// page for each prefix and the day it was read, 2026-12-13. That scan also reads build settings in .xcconfig files,
// which a site does not have, so that rule is not copied.
/** @type {[string, RegExp][]} */
const SECRET_SHAPES = [
  ["a private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ["a Stripe or Clerk secret key", /(?<![A-Za-z0-9_])sk_(?:org_)?(?:live|test)_[A-Za-z0-9]{16,}/],
  ["a RevenueCat or Stripe secret key", /(?<![A-Za-z0-9_])sk_[A-Za-z0-9]{20,}/],
  ["a Stripe restricted key", /(?<![A-Za-z0-9_])rk_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["a Stripe webhook signing secret", /(?<![A-Za-z0-9_])whsec_[A-Za-z0-9]{24,}/],
  ["a Supabase secret key", /(?<![A-Za-z0-9_])sb_secret_[A-Za-z0-9_-]{20,}/],
  ["a OneSignal API key", /(?<![A-Za-z0-9_])os_v2_[a-z]+_[A-Za-z0-9]{20,}/],
  ["an AWS access key id", /(?<![A-Za-z0-9])A[KS]IA[0-9A-Z]{16}(?![A-Za-z0-9])/],
  ["an AWS secret access key", /aws_?secret_?access_?key["']?[ \t]*[=:][ \t]*["']?[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+])/i],
  ["a GitHub token", /(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|ghs_[0-9]+_eyJ[A-Za-z0-9_-]{8,}\.|github_pat_[A-Za-z0-9_]{22,})/],
];
const JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{16,}/g;
const SECRET_NAMES = [".env", ".env.*", "*.env", "*.p8", "*.p12", "*.pfx", "*.pem", "*.key", "*.mobileprovision",
  "*.provisionprofile", "id_rsa", "id_ed25519", "*secret*.xcconfig"];
const SECRET_EXAMPLES = [".env.example", "example.env", "*.env.example", "*.example.env", "*.example.xcconfig",
  "*.template.xcconfig", "*.sample.xcconfig"];

/** A reason to stop with nothing sent or nothing recorded. */
class Stop extends Error {}

/** @param {string[]} args @param {boolean} [check] @returns {{ status: number | null, stdout: Buffer }} */
function git(args, check = true) {
  const done = spawnSync("git", args, { maxBuffer: 1 << 30 });
  if (done.error) throw new Stop(`git could not run: ${done.error.message}`);
  if (check && done.status !== 0) throw new Stop(`\`git ${args.join(" ")}\` failed: ${String(done.stderr).trim()}`);
  return done;
}

/** @param {{ stdout: Buffer }} done */
const text = (done) => String(done.stdout).trim();

/** @param {string} name @returns {string | null} */
function commitOf(name) {
  const done = git(["rev-parse", "--verify", "--quiet", `${name}^{commit}`], false);
  return done.status === 0 ? text(done) : null;
}

/** @param {string} pattern a name with * for any run of characters, as fnmatch reads it */
const glob = (pattern) => new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
/** @param {string} command */
const quoted = (command) => `'${command.replaceAll("'", `'\\''`)}'`;
/** @param {string} name */
function onPath(name) {
  return (process.env.PATH ?? "").split(delimiter).some((folder) => {
    try {
      accessSync(join(folder, name), constants.X_OK);
      return true;
    } catch {
      return false; // Not in this folder; the next one may have it.
    }
  });
}

function reviewer() {
  const named = (process.env.REVIEWER ?? "").trim() || text(git(["config", "--get", "workshop.reviewer"], false));
  if (named) return named;
  const lines = ["No reviewer is set. A reviewer is a command that reads the review on stdin and prints its findings,",
    "ending with a Verdict line. Choose a model other than the one that made the change."];
  const found = Object.keys(REVIEWERS).filter(onPath);
  if (found.length) {
    lines.push("For this clone and its worktrees, run one of these:");
    for (const name of found) lines.push(`  git config workshop.reviewer ${quoted(REVIEWERS[name])}`);
  } else {
    lines.push("Neither codex nor claude is on PATH. Install one, or set any command that does the same.");
  }
  lines.push("For one run, set REVIEWER in the environment: make review REVIEWER='...'");
  throw new Stop(lines.join("\n"));
}

/** @param {string} command */
const modelNamed = (command) => command.match(/(?:^|\s)(?:-m|--model)(?:=|\s+)(["']?)([^\s"']+)\1/)?.[2] ?? null;

/** The branch to compare with and the commit where HEAD left it, from the first branch that lacks HEAD. @param {string} head */
function baseOf(head) {
  const named = (process.env.REVIEW_BASE ?? "").trim();
  const upstream = named ? null : git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], false);
  const fallback = named ? null : git(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], false);
  const candidates = named ? [named] : [
    ...(upstream?.status === 0 ? [text(upstream)] : []), INTEGRATION, ...(fallback?.status === 0 ? [text(fallback)] : []),
  ];
  const present = [...new Set(candidates)].filter((name) => commitOf(name));
  if (!present.length) throw new Stop(`No branch to compare with: none of ${candidates.join(", ")} exists here. Fetch, or name one with REVIEW_BASE.`);
  for (const name of present) {
    const base = text(git(["merge-base", name, head]));
    if (base !== head) return { name, base };
  }
  throw new Stop(`Nothing to review: ${present.join(", ")} already holds HEAD.`);
}

/** Name the kind of secret in this text, or return null. @param {string} content */
function secretKind(content) {
  for (const [kind, shape] of SECRET_SHAPES) if (shape.test(content)) return kind;
  for (const token of content.matchAll(JWT)) {
    /** @type {unknown} */
    let claims;
    try {
      claims = JSON.parse(Buffer.from(token[1], "base64url").toString("utf8"));
    } catch {
      continue; // A middle part that is not JSON is not a token's claims, so it holds no role.
    }
    // Supabase's anon key is public. Its service-role key bypasses row level security.
    if (claims && typeof claims === "object" && "role" in claims && claims.role === "service_role") return "a Supabase service-role key";
  }
  return null;
}

/** Name the secret the review would send, or return null. @param {string} base @param {string} head @param {string} prompt */
function secretIn(base, head, prompt) {
  const kind = secretKind(prompt);
  if (kind) return `the diff or the commit messages hold ${kind}`;
  const listed = String(git(["diff", "--name-only", "-z", "--no-renames", base, head]).stdout).split("\0").filter(Boolean);
  for (const path of listed) {
    const name = (path.split("/").pop() ?? path).toLowerCase();
    const example = SECRET_EXAMPLES.some((pattern) => glob(pattern).test(name));
    if (!example && SECRET_NAMES.some((pattern) => glob(pattern).test(name))) return `${path} is a secret or signing file`;
  }
  return null;
}

/** @param {string} name @param {string} base @param {string} head */
function promptFor(name, base, head) {
  for (const document of [BRIEF, RULES]) if (!existsSync(document)) throw new Stop(`${document} is missing, and a review needs it.`);
  const count = text(git(["rev-list", "--count", `${base}..${head}`]));
  const log = String(git(["log", "--no-color", "--format=commit %H%n%n%B", `${base}..${head}`]).stdout);
  const diff = String(git(["diff", "--no-ext-diff", "--no-textconv", "--no-color", base, head]).stdout);
  const prompt = [
    readFileSync(BRIEF, "utf8").trimEnd(),
    `# The repository's rules: ${RULES}\n\n${readFileSync(RULES, "utf8").trimEnd()}`,
    `# The commits: ${count} on HEAD that ${name} does not have\n\n${log.trimEnd()}`,
    `# The diff: git diff ${base} ${head}\n\n${diff.trimEnd()}\n`,
  ].join("\n\n");
  return { count, prompt };
}

/**
 * What the reviewer printed. Its own process group lets a timeout stop every process it started.
 * @param {string} command @param {string} prompt @param {number} seconds @returns {Promise<string>}
 */
function ask(command, prompt, seconds) {
  return new Promise((resolve, reject) => {
    const child = spawn("/bin/sh", ["-c", command], { stdio: ["pipe", "pipe", "inherit"], detached: true });
    /** @type {Buffer[]} */
    const chunks = [];
    let late = false;
    const stopAll = () => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        // The group has already ended, which is what this asks for.
        if (!(error instanceof Error && "code" in error && (error.code === "ESRCH" || error.code === "EPERM"))) throw error;
      }
    };
    const interrupted = () => {
      stopAll();
      process.exit(130);
    };
    process.once("SIGINT", interrupted).once("SIGTERM", interrupted);
    const timer = setTimeout(() => {
      late = true;
      stopAll();
    }, seconds * 1000);
    child.stdout.on("data", (/** @type {Buffer} */ chunk) => chunks.push(chunk));
    child.stdin.on("error", (/** @type {NodeJS.ErrnoException} */ error) => {
      // A reviewer that exits without reading all of stdin closes the pipe; its exit status says what happened.
      if (error.code !== "EPIPE") reject(error);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Stop(`The reviewer could not start: ${error.message}. Nothing was recorded.`));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      process.off("SIGINT", interrupted).off("SIGTERM", interrupted);
      stopAll();
      if (late) reject(new Stop(`The reviewer gave no answer in ${seconds} seconds and was stopped. Nothing was recorded. REVIEW_TIMEOUT sets the limit in seconds.`));
      else if (code !== 0) reject(new Stop(`The reviewer exited with status ${code ?? signal}. Nothing was recorded.`));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    child.stdin.end(prompt);
  });
}

/** The verdict on the reviewer's last line, and the findings above it. Only the last line counts. @param {string} output */
function verdictOf(output) {
  const lines = output.trimEnd().split(/\r?\n/);
  if (!output.trim()) throw new Stop("The reviewer printed nothing. Nothing was recorded.");
  const found = VERDICT.exec(lines[lines.length - 1]);
  if (!found) {
    throw new Stop(`${output.trimEnd()}\n\nThe reviewer's last line, above, is not 'Verdict: pass' or 'Verdict: changes requested'. Nothing was recorded.`);
  }
  return { verdict: found[1].toLowerCase(), findings: lines.slice(0, -1).join("\n").trim() };
}

/** The local time with its offset from UTC, as 2026-12-16T22:04:54-08:00. */
function stamp(date = new Date()) {
  const offset = -date.getTimezoneOffset();
  const pad = (/** @type {number} */ value) => String(Math.floor(Math.abs(value))).padStart(2, "0");
  const local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${local}${offset < 0 ? "-" : "+"}${pad(offset / 60)}:${pad(offset % 60)}`;
}

/** Write the record through a temporary file, so a stopped run leaves no half of one. @param {string} head @param {string} record */
function write(head, record) {
  mkdirSync(REVIEWS, { recursive: true });
  const ignore = join(REVIEWS, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "# make review writes these. Each names one commit, so they stay out of Git.\n*\n");
  const target = join(REVIEWS, `${head}.md`);
  const temporary = join(REVIEWS, `.${head}.${process.pid}.tmp`);
  writeFileSync(temporary, record);
  renameSync(temporary, target);
  return target;
}

async function run() {
  if (text(git(["status", "--porcelain", "--untracked-files=no"]))) {
    throw new Stop("A tracked file has uncommitted changes. A review names one commit, so commit them first.");
  }
  const command = reviewer();
  const seconds = Number(process.env.REVIEW_TIMEOUT || TIMEOUT);
  if (!(Number.isFinite(seconds) && seconds > 0 && seconds <= 86400)) throw new Stop("REVIEW_TIMEOUT is the limit in seconds, a number above 0 and at most 86400.");
  const head = text(git(["rev-parse", "HEAD"]));
  const { name, base } = baseOf(head);
  const { count, prompt } = promptFor(name, base, head);
  const secret = secretIn(base, head, prompt);
  if (secret) throw new Stop(`Nothing was sent: ${secret}. Take it out of the commits before a review.`);
  console.log(`Sending ${count} commit(s) on HEAD that ${name} does not have to: ${command}`);
  const { verdict, findings } = verdictOf(await ask(command, prompt, seconds));
  const target = write(head, [
    `# Review of ${head}`, "",
    `Commit: ${head}`,
    `Range: ${base}..${head}, ${count} commit(s) that ${name} did not have`,
    `Reviewer: ${command}`,
    `Model: ${modelNamed(command) ?? "not named in the command"}`,
    `Date: ${stamp()}`, "",
    findings || "The reviewer gave no findings.", "",
    `Verdict: ${verdict}`, "",
  ].join("\n"));
  console.log(`${target}: Verdict: ${verdict}`);
  return verdict === "pass" ? 0 : 1;
}

/**
 * A failure, or null when .reviews/ holds a passing review of this commit that covers what `against` lacks.
 * @param {string} head @param {string} against @param {string} unchecked why there is no `against`
 */
function check(head, against, unchecked) {
  const sha = commitOf(head);
  if (!sha) throw new Stop(`${head} is not a commit here.`);
  const path = join(REVIEWS, `${sha}.md`);
  const short = sha.slice(0, 12);
  if (!existsSync(path)) return `No review of ${short}. Run make review, and push when its verdict is pass.`;
  const lines = readFileSync(path, "utf8").trimEnd().split(/\r?\n/);
  if (!lines.includes(`Commit: ${sha}`)) return `${path} does not name commit ${sha}. Run make review again.`;
  if (lines[lines.length - 1] !== "Verdict: pass") return `The review of ${short} asks for changes. Read ${path}, fix, commit, and run make review.`;
  // A range that cannot be checked fails, so a check that did not run never reads as passed.
  if (!against) return `The review of ${short} passed, but its range cannot be checked against road-to-1.0: ${unchecked}.`;
  if (!commitOf(against)) return `${against} is not in this clone, so the review's range cannot be checked. Fetch, then try again.`;
  const reviewed = lines.find((line) => line.startsWith("Range: "))?.slice("Range: ".length).split("..")[0] ?? "";
  const covered = reviewed !== "" && git(["merge-base", "--is-ancestor", reviewed, against], false).status === 0;
  if (!covered) {
    const target = /^[0-9a-f]{40,64}$/.test(against) ? against.slice(0, 12) : against;
    return `The review of ${short} starts at ${reviewed.slice(0, 12) || "no commit"}, so it leaves out commits that ${target} does not have. Run make review REVIEW_BASE=${INTEGRATION}.`;
  }
  console.log(`${short} has a passing review: ${path}`);
  return null;
}

function installHook() {
  const folder = text(git(["rev-parse", "--git-path", "hooks"]));
  const target = join(isAbsolute(folder) ? folder : join(process.cwd(), folder), "pre-push");
  if (lstatExists(target)) {
    const current = lstatSync(target).isFile() ? readFileSync(target, "utf8") : "";
    if (!current.includes(HOOK_MARK)) throw new Stop(`${target} is another pre-push hook. Add the lines of ${HOOK} to it by hand.`);
  }
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(HOOK, target);
  chmodSync(target, 0o755);
  console.log(`Installed ${target}. Git runs it before a push from any worktree of this clone.`);
}

/** True for a link too, even one that points nowhere. @param {string} path */
function lstatExists(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false; // Nothing is there.
  }
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  try {
    process.chdir(text(git(["rev-parse", "--show-toplevel"])));
    if (command === "run") return await run();
    if (command === "install-hook") {
      installHook();
      return 0;
    }
    if (command !== "check") throw new Stop("Usage: node tooling/review.mjs run | check [COMMIT] [--against REF] | install-hook");
    const at = rest.indexOf("--against");
    const against = at >= 0 ? (rest[at + 1] ?? "") : commitOf(INTEGRATION) ? INTEGRATION : "";
    const unchecked = at >= 0
      ? "the push creates road-to-1.0 on the remote, so there is nothing to compare with. Push with --no-verify if that is what you mean"
      : `${INTEGRATION} is not in this clone. Run git fetch origin road-to-1.0, then try again`;
    const commit = rest.find((word, index) => index !== at && index !== at + 1 && word !== "--against") ?? "HEAD";
    const failure = check(commit, against, unchecked);
    if (failure) {
      console.error(failure);
      return 1;
    }
    return 0;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    console.error(error.message);
    return 2;
  }
}

process.exitCode = await main();
