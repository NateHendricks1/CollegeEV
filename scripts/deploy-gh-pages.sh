#!/usr/bin/env bash
# Build CollegeEV for GitHub Pages and publish it to the gh-pages branch.
set -euo pipefail

cd "$(dirname "$0")/.."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

ASTRO_BASE=/CollegeEV/ ASTRO_SITE=https://natehendricks1.github.io \
  ./node_modules/.bin/astro build --outDir "$tmp/site"
touch "$tmp/site/.nojekyll"

# Create an orphan commit without changing the working tree or the main index.
GIT_INDEX_FILE="$tmp/index" git --work-tree="$tmp/site" add --all --force .
tree="$(GIT_INDEX_FILE="$tmp/index" git write-tree)"
source_commit="$(git rev-parse --short HEAD)"
commit="$(git commit-tree "$tree" -m "Deploy CollegeEV to GitHub Pages from $source_commit")"

if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  git -c http.https://github.com/.extraheader="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)" \
    push --force origin "$commit:refs/heads/gh-pages"
else
  git push --force origin "$commit:refs/heads/gh-pages"
fi

echo "Published $commit to gh-pages: https://natehendricks1.github.io/CollegeEV/"
