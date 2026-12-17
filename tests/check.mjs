// `check(id, name, [options], run)` is `test` for a check a builder may turn off (scripts/checks.json).
//
// While the check is on it is an ordinary test, and a failure adds the check's id and the way to turn it off.
// While product.json turns it off, the test still runs, its result goes to test-results/checks-off.jsonl,
// and the run reports it as skipped with the builder's reason. It is never counted as passed, and
// `make verify` ends by saying whether it would have passed anyway. A test that skips itself while it runs,
// before or after an await, or whose options skip it, is recorded as skipped, and the report says it did not run.
import { test } from "node:test";
import { advice, CHECKS, note, read } from "../scripts/checks.mjs";

/** @import { TestContext, TestOptions } from "node:test" */

const { off } = read(process.cwd());

/**
 * @param {string} id an id of scripts/checks.json that has a switch
 * @param {string} name
 * @param {...(TestOptions | ((t: TestContext) => unknown))} rest the options, then the test
 */
export function check(id, name, ...rest) {
  if (!CHECKS.some((listed) => listed.id === id && listed.switch)) {
    throw new Error(`check("${id}"): scripts/checks.json lists no check with that id and a switch. A check that protects a visitor uses test().`);
  }
  const options = /** @type {TestOptions} */ (rest.length > 1 ? rest[0] : {});
  const body = /** @type {(t: TestContext) => unknown} */ (rest[rest.length - 1]);
  const why = off.get(id);
  if (why === undefined) {
    return test(name, options, async (t) => {
      try {
        await body(t);
      } catch (error) {
        if (error instanceof Error) error.message += advice(id);
        throw error;
      }
    });
  }
  // Node never calls a test whose options skip it, so the options' skip is read here, where it can be recorded.
  const { skip, ...others } = options;
  return test(name, others, async (t) => {
    if (skip) {
      note(process.cwd(), { id, test: name, outcome: "skipped", detail: typeof skip === "string" ? skip : "" });
      return t.skip(`off: ${why}`);
    }
    /** The reason the test gave when it skipped itself, "" for none, and undefined while it has not. @type {string | undefined} */
    let skipped;
    // The test gets the context through a watcher, so a skip it asks for is seen whenever it comes. The
    // methods are bound to the real context, which keeps its private state.
    const context = /** @type {TestContext} */ (new Proxy(t, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        if (key === "skip") return (/** @type {string | undefined} */ message) => { skipped = message ?? ""; return target.skip(message); };
        return typeof value === "function" ? value.bind(target) : value;
      },
    }));
    /** @type {{ outcome: "passed" | "failed", detail?: string }} */
    // A test that throws before it returns a promise is still a failed check, so it starts inside one.
    const found = await Promise.resolve().then(() => body(context)).then(
      () => ({ outcome: "passed" }),
      (error) => ({ outcome: "failed", detail: String(error?.message ?? error).split("\n")[0] }),
    );
    // A test that skipped itself and did not fail did not run, whatever it returned.
    /** @type {{ outcome: "passed" | "failed" | "skipped", detail?: string }} */
    const result = skipped !== undefined && found.outcome === "passed" ? { outcome: "skipped", detail: skipped } : found;
    note(process.cwd(), { id, test: name, ...result });
    t.skip(`off: ${why}`);
  });
}
