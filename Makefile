# A shell can set CDPATH, and then `cd site` goes to a folder named site somewhere else and prints it.
# Make hands every recipe, and every make a recipe starts, the shell's environment, so this takes CDPATH
# out of it for all of them. Nothing in a recipe needs it.
unexport CDPATH
# Node keeps compiled code in the temporary folder, with new files for every path it sees. The tests build
# sites in new folders each time, and that left millions of files. A build takes as long without it.
export NODE_DISABLE_COMPILE_CACHE = 1

ifeq ($(AGAIN),1)
override ALL := 1
export ALL
endif

.PHONY: verify verify-steps checks checks-list facts types lint build budgets links test test-browsers dev publish-check live-check ci-local

# What `make verify` leaves out unless ALL=1. The workshop's factory.mk lengthens it.
NOT_RUN = the build, the size budgets, the links, and the browser tests

# The one verify command, and it takes seconds: the checks product.json turns off, the fact files against
# product.json, the type check, and the lint of every page, script, and style. In the workshop it also runs the
# tests that build no site. ALL=1 adds what takes minutes: the build, the size budgets, the links between the
# built pages, the browser tests, and in the workshop the tests that build a whole site. GitHub runs ALL=1.
# The run says in one line what it left out, so that nothing that did not run reads as passed. Whatever
# happens, the last thing it prints is each check that is off, with its reason, and whether that check would have
# passed anyway. A run that fails reads the same way, so the list never goes missing.
verify:
	@status=0; $(MAKE) --no-print-directory verify-steps || status=$$?; \
	  $(if $(filter 1,$(ALL)),,echo "Not run: $(NOT_RUN). make verify ALL=1 runs them.";) \
	  node scripts/checks.mjs --report || status=1; exit $$status

verify-steps: checks facts
	+$(MAKE) --no-print-directory $(if $(filter 1,$(ALL)),types lint build budgets links test,-j3 types lint) $(FACTORY_CHECKS)

# Refuses a wrong site.checks_off entry in product.json, and clears the records of the last run.
checks:
	node scripts/checks.mjs

# Every check, with what it holds a page to, or why it has no switch.
checks-list:
	node scripts/checks.mjs --list

facts:
	node scripts/facts.mjs

# Every .mjs file outside vendor/. The astro check in build covers the pages and their TypeScript.
types:
	$(or $(wildcard node_modules/.bin/tsc),npx tsc) -p tsconfig.tools.json

# Biome reads every page, component, script, and style outside vendor/, in well under a second. biome.json says which
# rules it keeps and why the rest are off.
lint:
	$(or $(wildcard node_modules/.bin/biome),npx biome) lint --error-on-warnings .

build:
	npx astro check
	npx astro build

budgets:
	node scripts/budgets.mjs

# Reads dist/ and follows no link off the site, so it needs no network.
links:
	node scripts/links.mjs

# Serves dist/ on a free port for the tests, so a dev server or another site's tests can run beside them.
SUITE = tests/*.test.mjs
test:
	ENGINE=$(ENGINE) node scripts/serve.mjs node --test --test-concurrency=1 $(SUITE)

# The browser tests in WebKit, the engine of Safari, and then in Firefox. Verify runs them in Chromium.
# It builds first, and fails when either engine fails. Run `npx playwright install webkit firefox` once.
# The engine is an argument to the inner make, so an ENGINE given to this target cannot replace it.
test-browsers: build
	@node scripts/checks.mjs >/dev/null || exit 1; status=0; for engine in webkit firefox; do \
	  echo "== The browser tests in $$engine"; \
	  $(MAKE) --no-print-directory test ENGINE=$$engine SUITE=tests/site.test.mjs || status=1; \
	done; node scripts/checks.mjs --report || status=1; exit $$status

dev:
	npx astro dev

# Run before the site goes live. It fails while a page still shows the workshop's example,
# a link still points at example.com, or SITE, the App Store id, or a supplied share picture is wrong.
# It ends with each check product.json turns off, so a site never goes live with one unnoticed.
publish-check:
	node scripts/publish.mjs

# Reads the live site at SITE as a stranger does, and says whether its host keeps it fast, findable, and
# safe: HTTP/2, compression, redirects, caching, TLS records, the files a link and a search engine read, and
# three safety headers. `make live-check SITE=https://example.org`. HOST=github-pages turns the rules that
# host cannot meet into advice. HTTP=http://host:port/ names the plain-HTTP address when the site is on a port.
# SITE can come from the environment. HOST and HTTP are read from the command line only.
live-check:
	node scripts/live-check.mjs "$(SITE)" $(if $(filter command line,$(origin HOST)),--host "$(HOST)") $(if $(filter command line,$(origin HTTP)),--http "$(HTTP)")

# The Verify workflow's checks, run here in a fresh clone of the commit, with a record of what ran
# under .ci-local/. For a repository whose workflow cannot start. BROWSERS=1 adds test-browsers,
# which the workflow does not run. POST=1 also leaves the record as a comment on the commit on
# GitHub. It never sets a status. Only 1 turns an option on.
ci-local:
	node scripts/ci-local.mjs $(if $(filter 1,$(BROWSERS)),--browsers) $(if $(filter 1,$(POST)),--post)

# The workshop's own targets. A generated site has no tooling/ folder.
-include tooling/factory.mk
