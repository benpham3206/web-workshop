// What counts as a document: a Markdown file, a GitHub workflow, and the Dependabot config. A test that
// reads one of these has to be able to fail when the document is wrong, so tooling/mutants.json breaks each.

/** The folders a test reads from that hold no document of this repository: packages, builds, and records. */
const OUTSIDE = /^(?:node_modules|dist|dist-site|\.astro|test-results|\.ci-local|\.git)\//;

/**
 * Whether a path, relative to the repository's root, is a document of the repository.
 * @param {string} path
 */
export function isDocument(path) {
  if (path.startsWith("../") || OUTSIDE.test(path)) return false;
  return /\.md$/.test(path) || /^\.github\/(?:workflows\/[^/]+\.ya?ml|dependabot\.ya?ml)$/.test(path);
}
