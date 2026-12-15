// Notes which documents each test reads as it runs, so a test that reads one can be held to a mutant.
//
//   DOCUMENT_READS=reads.jsonl node --import ./tooling/document-reads.mjs --test tooling/tests/*.test.mjs
//
// It writes one JSON line for each read: { "test": "<file>::<name>" or null, "read": "<document>" }. A read
// counts only when a test file makes it. A document the factory's own code reads while it generates a site is
// the factory's, and a test that only calls that code owes no mutant. A null test is a read made outside any
// test, such as at the top of a file, where no mutant can be matched to the test that needs it.
import { appendFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDocument } from "./lib/documents.mjs";

const require = createRequire(import.meta.url);
/** The same module the tests import from, which a plain import would give a frozen copy of. */
const fs = /** @type {Record<string, Function> & { promises: Record<string, Function> }} */ (require("node:fs"));
const nodeTest = /** @type {Function & Record<string, unknown>} */ (require("node:test"));

const OUT = process.env.DOCUMENT_READS;
if (!OUT) throw new Error("DOCUMENT_READS names the file the reads go to.");
const ROOT = resolve(process.env.DOCUMENT_ROOT ?? process.cwd());
const SELF = fileURLToPath(import.meta.url);
const FILE = relative(ROOT, process.argv[1] ?? "");

/** The name of the test that is running, or null. @type {string | null} */
let running = null;

/** Whether the code that asked for the read stands in a test file, read from the stack. */
function askedByATest() {
  for (const line of new Error().stack?.split("\n").slice(1) ?? []) {
    const where = /(file:\/\/[^\s)]+?):\d+:\d+\)?$/.exec(line.trim())?.[1];
    if (!where) continue;
    const path = fileURLToPath(where);
    if (path !== SELF) return path.endsWith(".test.mjs");
  }
  return false;
}

/** @param {unknown} path */
function noteRead(path) {
  const name = path instanceof URL ? fileURLToPath(path) : path;
  if (typeof name !== "string") return;
  const document = relative(ROOT, resolve(name));
  if (isDocument(document) && askedByATest()) appendFileSync(OUT ?? "", JSON.stringify({ test: running === null ? null : `${FILE}::${running}`, read: document }) + "\n");
}

for (const name of /** @type {const} */ (["readFileSync", "readFile"])) {
  const original = fs[name];
  fs[name] = function (/** @type {unknown} */ path, /** @type {unknown[]} */ ...rest) {
    noteRead(path);
    return original.call(this, path, ...rest);
  };
}
const promised = fs.promises.readFile;
fs.promises.readFile = function (/** @type {unknown} */ path, /** @type {unknown[]} */ ...rest) {
  noteRead(path);
  return promised.call(this, path, ...rest);
};

/**
 * `register` with the running test's name noted until the test returns, or until its promise settles. It keeps
 * the arguments, so the runner sees what it was given.
 * @param {Function} register `test` or `it`
 */
function noting(register) {
  /**
   * @this {unknown}
   * @param {unknown[]} args
   */
  const registering = function (...args) {
    const at = args.findIndex((one) => typeof one === "function");
    const body = /** @type {Function | undefined} */ (args[at]);
    if (body) {
      const options = /** @type {{ name?: string } | undefined} */ (args.find((one) => one && typeof one === "object"));
      const name = String(args.find((one) => typeof one === "string") ?? options?.name ?? body.name);
      /** @this {unknown} */
      const wrapped = function (/** @type {unknown} */ context) {
        running = name;
        /** @type {any} */
        let result;
        try {
          result = body.call(this, context);
        } catch (error) {
          running = null;
          throw error;
        }
        if (result && typeof result.then === "function") return result.finally(() => { running = null; });
        running = null;
        return result;
      };
      // The runner reads a test function's length to tell a callback test from the rest.
      Object.defineProperty(wrapped, "length", { value: body.length });
      args[at] = wrapped;
    }
    return register.apply(this, /** @type {never} */ (args));
  };
  return Object.assign(registering, register);
}
nodeTest.test = noting(/** @type {Function} */ (nodeTest.test));
nodeTest.it = noting(/** @type {Function} */ (nodeTest.it));
syncBuiltinESMExports();
