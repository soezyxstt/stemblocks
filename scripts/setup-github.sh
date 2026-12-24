#!/usr/bin/env bash
# Sets up the repository on GitHub: description, topics, labels, Discussions, Pages, security and the rules for main.
# The owner runs it once, after the workflows are on main and the first CI run has passed. Running it again does no harm.
# It needs gh, signed in as someone who administers the repository.
#   scripts/setup-github.sh --dry-run   prints what it would do
#   scripts/setup-github.sh             does it
set -euo pipefail

repo=${REPO:-soezyxstt/stemblocks}
dry=
[ "${1:-}" = --dry-run ] && dry=1

run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  [ -n "$dry" ] || "$@"
}
api() { run gh api --silent -H "X-GitHub-Api-Version: 2022-11-28" "$@"; }
put_json() { # path, body
  printf '+ gh api --method PUT %s\n%s\n' "$1" "$2"
  [ -n "$dry" ] || gh api --silent --method PUT "$1" --input - <<< "$2"
}

command -v gh > /dev/null || { echo "Install the GitHub command line first: https://cli.github.com" >&2; exit 1; }
gh auth status > /dev/null
owner=${repo%%/*}
name=${repo#*/}

echo "== Description and features"
run gh repo edit "$repo" \
  --description "Physics models that students can play, take apart and change. One JSON document each, for React and for AI agents." \
  --homepage "https://$owner.github.io/$name/" \
  --add-topic physics --add-topic simulation --add-topic education --add-topic stem --add-topic engineering \
  --add-topic webgl --add-topic react --add-topic typescript --add-topic json --add-topic visualization \
  --add-topic interactive --add-topic mcp --add-topic ai-agents \
  --enable-issues --enable-discussions --enable-wiki=false --enable-projects=false \
  --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false \
  --delete-branch-on-merge --allow-update-branch
api --method PATCH "repos/$repo" -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY

echo "== Labels: the ones of GitHub get the names of this project, the workflow makes the rest"
labels=$(gh label list --repo "$repo" --limit 200 --json name --jq '.[].name')
has() { grep -qxF "$1" <<< "$labels"; }
rename() {
  has "$1" || return 0
  if has "$2"; then echo "  \"$1\" and \"$2\" both exist. Delete the first by hand when nothing uses it"; else run gh label edit "$1" --repo "$repo" --name "$2"; fi
}
rename bug "type: bug"
rename enhancement "type: feature"
rename documentation "type: docs"
rename question "type: question"
rename duplicate "status: duplicate"
rename wontfix "status: not planned"
run gh workflow run labels.yml --repo "$repo" --ref main

echo "== Pages, from the workflow"
if gh api --silent "repos/$repo/pages" 2> /dev/null; then
  api --method PUT "repos/$repo/pages" -f build_type=workflow
else
  api --method POST "repos/$repo/pages" -f build_type=workflow
fi
run gh workflow run pages.yml --repo "$repo" --ref main

echo "== Actions: read-only by default, and allowed to open the version pull request"
put_json "repos/$repo/actions/permissions/workflow" '{ "default_workflow_permissions": "read", "can_approve_pull_request_reviews": true }'
run gh workflow run release.yml --repo "$repo" --ref main

echo "== The environment for npm: the owner approves, and only main can use it"
id=$(gh api "users/$owner" --jq .id)
put_json "repos/$repo/environments/npm" "{ \"reviewers\": [{ \"type\": \"User\", \"id\": $id }], \"deployment_branch_policy\": { \"protected_branches\": false, \"custom_branch_policies\": true } }"
if [ -n "$dry" ] || ! gh api "repos/$repo/environments/npm/deployment-branch-policies" --jq '.branch_policies[].name' | grep -qx main; then
  api --method POST "repos/$repo/environments/npm/deployment-branch-policies" -f name=main
fi

echo "== Security"
api --method PUT "repos/$repo/private-vulnerability-reporting"
api --method PUT "repos/$repo/vulnerability-alerts"
api --method PUT "repos/$repo/automated-security-fixes"
printf '%s\n' '+ secret scanning with push protection'
[ -n "$dry" ] || gh api --silent --method PATCH "repos/$repo" --input - <<< '{ "security_and_analysis": { "secret_scanning": { "status": "enabled" }, "secret_scanning_push_protection": { "status": "enabled" } } }'

# No review is required, because one person cannot approve their own pull request.
# Administrators are not held to the rules, so that the owner can repair something in a hurry.
echo "== Rules for main: CI must pass, no force push, no deletion"
put_json "repos/$repo/branches/main/protection" '{
  "required_status_checks": { "strict": false, "checks": [{ "context": "CI", "app_id": 15368 }] },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "required_linear_history": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}'

cat <<EOF

Done. These steps have no command:
  - Sponsors: https://github.com/sponsors/accounts
  - npm organisation, first publish and trusted publishers: RELEASING.md
  - Approval for the workflows of new contributors: https://github.com/$repo/settings/actions
  - A picture for links: https://github.com/$repo/settings, "Social preview"
EOF
