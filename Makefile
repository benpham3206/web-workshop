.PHONY: verify build budgets test dev

# The one verify command: build, check size budgets, then the world's contract in a browser.
verify: build budgets test

build:
	npx astro check
	npx astro build

budgets:
	node scripts/budgets.mjs

test:
	@if curl -sf http://localhost:4321/ > /dev/null; then \
	  node --test --test-concurrency=1 tests/*.test.mjs; \
	else \
	  npx astro preview --port 4321 > /tmp/web-workshop-preview.log 2>&1 & pid=$$!; \
	  for i in $$(seq 1 50); do curl -sf http://localhost:4321/ > /dev/null && break; sleep 0.2; done; \
	  node --test --test-concurrency=1 tests/*.test.mjs; status=$$?; kill $$pid 2>/dev/null; exit $$status; \
	fi

dev:
	npx astro dev
