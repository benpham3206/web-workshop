// `make lint`: ESLint reads every .mjs file outside vendor/ at its recommended level, with two rules
// of this repository's own. tsconfig.tools.json has the matching type check.
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";

const EMPTY_CATCH = "This drops the error and says nothing. Handle it, or read through unreadableAs in scripts/unreadable.mjs, which names what a failed read counts as.";
const FIXED_WAIT = "A fixed wait is too short on a slow machine and wasted time on a fast one. Wait for an event, an element, or a frame. A check that nothing happens calls nothingHappensFor in tests/site.test.mjs.";

export default defineConfig([
  globalIgnores(["vendor/**", "dist/**", "dist-site/**", ".astro/**"]),
  {
    files: ["**/*.mjs"],
    extends: [js.configs.recommended],
    // No comment in a file turns a rule off.
    linterOptions: { noInlineConfig: true },
    rules: {
      // The type check reports every undefined name, and it knows which names Node and the browser give.
      "no-undef": "off",
      // A comment in a catch block satisfies ESLint's own no-empty, so the empty catch has its own rule.
      "no-restricted-syntax": ["error",
        { selector: "CatchClause > BlockStatement[body.length=0]", message: EMPTY_CATCH },
        { selector: "CallExpression[callee.property.name='catch'] > :function > BlockStatement[body.length=0]", message: EMPTY_CATCH },
        { selector: "CallExpression[callee.property.name='waitForTimeout']:not(VariableDeclarator[id.name='nothingHappensFor'] CallExpression)", message: FIXED_WAIT },
      ],
      // These comments would switch the type check off for a line or a file.
      "no-warning-comments": ["error", { terms: ["@ts-ignore", "@ts-expect-error", "@ts-nocheck"], location: "anywhere" }],
    },
  },
]);
