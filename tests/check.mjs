// `check(id, name, [options], run)` is `test` for a check a builder may turn off (scripts/checks.json).
//
// While the check is on it is an ordinary test, and a failure adds the check's id and the way to turn it off.
// While product.json turns it off, the test still runs, its result goes to test-results/checks-off.jsonl,
// and the run reports it as skipped with the builder's reason. It is never counted as passed, and
// `make verify` ends by saying whether it would have passed anyway.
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
  return test(name, options, async (t) => {
    /** @type {{ outcome: "passed" | "failed", detail?: string }} */
    // A test that throws before it returns a promise is still a failed check, so it starts inside one.
    const found = await Promise.resolve().then(() => body(t)).then(
      () => ({ outcome: "passed" }),
      (error) => ({ outcome: "failed", detail: String(error?.message ?? error).split("\n")[0] }),
    );
    note(process.cwd(), { id, test: name, ...found });
    t.skip(`off: ${why}`);
  });
}
