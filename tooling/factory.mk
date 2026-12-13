# The factory's targets. A generated site has no tooling/ folder, so it has none of these.
PRODUCT ?= tooling/tests/fixtures/every-field/product.json
PLAN ?= tooling/tests/fixtures/every-field/plan.json
OUTPUT ?= dist-site/every-field
PROJECT ?=
APPLY ?=

.PHONY: factory validate generate adopt update

# `make verify` at the workshop also runs the factory tests.
verify: factory

factory:
	node --test tooling/tests/*.test.mjs

validate:
	node tooling/site.mjs validate --product "$(PRODUCT)" --plan "$(PLAN)"

generate:
	node tooling/site.mjs generate --product "$(PRODUCT)" --plan "$(PLAN)" --output "$(OUTPUT)"

adopt:
	node tooling/site.mjs adopt --product "$(PRODUCT)" --plan "$(PLAN)" --project "$(PROJECT)"

# With PRODUCT and PLAN given on the command line, update also replaces the site's copies of them.
update:
	node tooling/site.mjs update --project "$(PROJECT)" \
	  $(if $(filter command line,$(origin PRODUCT)),--product "$(PRODUCT)" --plan "$(PLAN)") $(if $(APPLY),--apply)
