.PHONY: verify facts types lint build budgets links test test-browsers dev publish-check ci-local

# The one verify command: the fact files against product.json, the type check and lint of the scripts
# and tests, build, size budgets, the links between the built pages, then the browser tests.
verify: facts types lint build budgets links test

facts:
	node scripts/facts.mjs

# Every .mjs file outside vendor/. The astro check in build covers the pages and their TypeScript.
types:
	npx tsc -p tsconfig.tools.json

lint:
	npx eslint --max-warnings 0 "**/*.mjs"

build:
	npx astro check
	npx astro build

budgets:
	node scripts/budgets.mjs

# Reads dist/ and follows no link off the site, so it needs no network.
links:
	node scripts/links.mjs

# Astro's preview hands the port to a server of its own and returns, so the server is stopped by
# name when the tests end. Left running, it would answer the next site checked on this machine,
# and that site's tests would read this one.
ASTRO = node node_modules/astro/bin/astro.mjs
SUITE = tests/*.test.mjs
test:
	@$(ASTRO) preview stop > /dev/null 2>&1; \
	$(ASTRO) preview --port 4321 > /tmp/web-workshop-preview.log 2>&1 & \
	for i in $$(seq 1 50); do curl -sf http://localhost:4321/ > /dev/null && break; sleep 0.2; done; \
	ENGINE=$(ENGINE) node --test --test-concurrency=1 $(SUITE); status=$$?; \
	$(ASTRO) preview stop > /dev/null 2>&1; exit $$status

# The browser tests in WebKit, the engine of Safari, and then in Firefox. Verify runs them in Chromium.
# It builds first, and fails when either engine fails. Run `npx playwright install webkit firefox` once.
# The engine is an argument to the inner make, so an ENGINE given to this target cannot replace it.
test-browsers: build
	@status=0; for engine in webkit firefox; do \
	  echo "== The browser tests in $$engine"; \
	  $(MAKE) --no-print-directory test ENGINE=$$engine SUITE=tests/site.test.mjs || status=1; \
	done; exit $$status

dev:
	npx astro dev

# Run before the site goes live. It fails while a page still shows the workshop's example
# or a link still points at example.com.
publish-check:
	node scripts/publish.mjs

# The Verify workflow's checks, run here in a fresh clone of the commit, with a record of what ran
# under .ci-local/. For a repository whose workflow cannot start. BROWSERS=1 adds test-browsers,
# which the workflow does not run. POST=1 also leaves the record as a comment on the commit on
# GitHub. It never sets a status. Only 1 turns an option on.
ci-local:
	node scripts/ci-local.mjs $(if $(filter 1,$(BROWSERS)),--browsers) $(if $(filter 1,$(POST)),--post)

# The workshop's own targets. A generated site has no tooling/ folder.
-include tooling/factory.mk
