# The factory's targets. A generated site has no tooling/ folder, so it has none of these.
# PLAN is the app's plan. Without it, app-workshop's plan beside PRODUCT is used, and where there is
# none, the site writes its own. So a PRODUCT of your own is never handed the fixture's plan.
PRODUCT ?= tooling/tests/fixtures/every-field/product.json
PLAN ?=
OUTPUT ?= dist-site/every-field
PROJECT ?=
APPLY ?=

.PHONY: factory mutants validate generate site adopt update vendor shots first-paint

# `make verify` at the workshop also runs the factory tests, then the mutants: each check broken on purpose.
verify-steps: factory mutants

# The factory tests, and a note of which document each one read. A test that reads a Markdown file, the
# workflow, or dependabot.yml owes a mutant in tooling/mutants.json, so a document no test can fail on
# cannot be added unseen.
factory:
	node tooling/mutants-owed.mjs tooling/tests/*.test.mjs

# Break each check's subject on purpose, in a copy, and fail when its test does not notice. The runner is
# app-workshop's own, in vendor/app-workshop/, and it copies only what Git tracks. Stage a new file first.
mutants:
	python3 vendor/app-workshop/mutants.py tooling/mutants.json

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
