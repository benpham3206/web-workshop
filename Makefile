.PHONY: verify facts build budgets links test dev publish-check ci-local

# The one verify command: the fact files against product.json, build, size budgets, the links
# between the built pages, then the browser tests.
verify: facts build budgets links test

facts:
	node scripts/facts.mjs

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
test:
	@$(ASTRO) preview stop > /dev/null 2>&1; \
	$(ASTRO) preview --port 4321 > /tmp/web-workshop-preview.log 2>&1 & \
	for i in $$(seq 1 50); do curl -sf http://localhost:4321/ > /dev/null && break; sleep 0.2; done; \
	node --test --test-concurrency=1 tests/*.test.mjs; status=$$?; \
	$(ASTRO) preview stop > /dev/null 2>&1; exit $$status

dev:
	npx astro dev

# Run before the site goes live. It fails while a page still shows the workshop's example
# or a link still points at example.com.
publish-check:
	node scripts/publish.mjs

# The Verify workflow's checks, run here in a fresh clone of the commit, with a record of what ran
# under .ci-local/. For a repository whose workflow cannot start. POST=1 also leaves
# the record as a comment on the commit on GitHub. It never sets a status. Only 1 turns it on.
ci-local:
	node scripts/ci-local.mjs $(if $(filter 1,$(POST)),--post)

# The workshop's own targets. A generated site has no tooling/ folder.
-include tooling/factory.mk
