#!/bin/sh
# web-workshop review hook. `make hooks` installs it as this clone's pre-push hook.
# A push to road-to-1.0 goes ahead only when .reviews/ holds a passing review of the commit it sends,
# and that review covers every commit the branch does not have yet. A push to any other branch is not checked.
# `git push --no-verify` skips every pre-push hook, this one included.
top=$(git rev-parse --show-toplevel) || exit 1
status=0
while read -r _ local_sha remote_ref remote_sha; do
  [ "$remote_ref" = refs/heads/road-to-1.0 ] || continue
  # A deletion sends no commit, and a new branch has nothing on the remote to compare with.
  case $local_sha in *[!0]*) ;; *) continue ;; esac
  case $remote_sha in *[!0]*) against=$remote_sha ;; *) against= ;; esac
  if [ ! -f "$top/tooling/review.mjs" ]; then
    echo "This checkout has no tooling/review.mjs, so no review of $local_sha can be checked." >&2
    status=1
    continue
  fi
  node "$top/tooling/review.mjs" check "$local_sha" --against "$against" || status=1
done
exit "$status"
