#!/bin/sh
set -eu

actionlint .github/workflows/verify.yml templates/site/verify.yml
zizmor --offline .github/dependabot.yml .github/workflows/verify.yml templates/site/verify.yml

# Actionlint uses ShellCheck for workflow snippets. Run it on tracked and new shell files too.
git ls-files -z --cached --others --exclude-standard -- '*.sh' |
  xargs -0 shellcheck --
