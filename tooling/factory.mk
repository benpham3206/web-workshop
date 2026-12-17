# The factory's targets. A generated site has no tooling/ folder, so it has none of these.
# PLAN is the app's plan. Without it, app-workshop's plan beside PRODUCT is used, and where there is
# none, the site writes its own. So a PRODUCT of your own is never handed the fixture's plan.
PRODUCT ?= tooling/tests/fixtures/every-field/product.json
PLAN ?=
OUTPUT ?= dist-site/every-field
PROJECT ?=
APPLY ?=

.PHONY: check factory validate generate site adopt update vendor shots first-paint
.PHONY: ci-example ci-factory ci-colors ci-dew ci-world ci-smallest lint-ci
.PHONY: review push-check hooks

# `make verify` at the workshop also runs the factory tests, and `make verify ALL=1` the ones that build a whole site.
NOT_RUN = the build, the size budgets, the links, the browser tests, and the factory tests that build a whole site
FACTORY_CHECKS := factory $(if $(filter 1,$(AGAIN)),lint-ci)

# The factory tests: ownership of every file, generation, adopt, update, and what each leaves of a builder's edits.
check:
	@node tooling/coverage-check.mjs

factory: check
	node --test --test-reporter=spec tooling/tests/*.test.mjs

ci-example:
	+$(MAKE) verify ALL=1 FACTORY_CHECKS=

ci-factory:
	+$(MAKE) factory ALL=0 AGAIN=0

ci-colors ci-dew ci-world ci-smallest:
	node tooling/verify-generated.mjs $(@:ci-%=%)

lint-ci:
	uv run --isolated --no-project --with-requirements tooling/ci-tools.txt sh tooling/lint-ci.sh

PLAN_OPTION = $(if $(PLAN),--plan "$(PLAN)")

validate:
	node tooling/site.mjs validate --product "$(PRODUCT)" $(PLAN_OPTION)

generate:
	node tooling/site.mjs generate --product "$(PRODUCT)" $(PLAN_OPTION) --output "$(OUTPUT)"

# A new site, with its packages installed, that has run its own make verify. The last line says
# make, not $(MAKE): make -n runs a line that says $(MAKE), and this one installs packages.
site: generate
	cd "$(OUTPUT)" && npm ci && make verify

adopt:
	node tooling/site.mjs adopt --product "$(PRODUCT)" $(PLAN_OPTION) --project "$(PROJECT)"

# With PRODUCT given on the command line, update also replaces the site's copies of the inputs.
update:
	node tooling/site.mjs update --project "$(PROJECT)" \
	  $(if $(filter command line,$(origin PRODUCT)),--product "$(PRODUCT)") $(PLAN_OPTION) $(if $(APPLY),--apply)

# Take new copies of app-workshop's schemas, example inputs, and design coverage. APP is its checkout.
vendor:
	node tooling/vendor.mjs "$(APP)"

# Time the home page's first paint on a modelled phone network. It builds first, unless DIST names a
# build you already have. RUNS, ENGINE=chromium, RECORDS, the bytes in a TLS record, and DIRECT=1, which
# arrives with no redirect, are optional.
DIST ?=
RUNS ?=
RECORDS ?=
DIRECT ?=
THEN ?=
first-paint: $(if $(DIST),,build)
	node tooling/first-paint.mjs $(if $(DIST),--dist "$(DIST)") $(if $(RUNS),--runs "$(RUNS)") \
	  $(if $(ENGINE),--engine "$(ENGINE)") $(if $(RECORDS),--records "$(RECORDS)") $(if $(filter 1,$(DIRECT)),--direct) $(if $(THEN),--then "$(THEN)")

# Photograph the running site (make dev, or astro preview) at Mac, iPad, and iPhone widths.
shots:
	node tooling/shots.mjs "$(or $(SHOTS),shots)"

# A second model reads the commits that are not pushed yet, and its findings go to .reviews/<commit>.md.
# The reviewer is REVIEWER or `git config workshop.reviewer`. It can hold quotes and a semicolon, so it goes to
# the tool as typed. Make reads a dollar sign on the command line, so write it $$ there, or set REVIEWER in the
# environment, where it passes as typed. REVIEW_TIMEOUT is in seconds, 1200 by default. REVIEW_BASE names the one
# branch to compare with. Without it, the upstream, then origin/road-to-1.0, then the default branch.
override export REVIEWER := $(value REVIEWER)
review:
	@node tooling/review.mjs run

# Fails unless HEAD has a passing review that covers every commit origin/road-to-1.0 lacks.
push-check:
	@node tooling/review.mjs check

# Installs tooling/pre-push.sh as the clone's pre-push hook, which runs push-check on a push to road-to-1.0.
hooks:
	@node tooling/review.mjs install-hook
