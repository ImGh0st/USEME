#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "Run this script inside the cloned USEME Git repository." >&2
  exit 1
}
cd "$ROOT"

if ! command -v git >/dev/null 2>&1; then
  echo "Git is required. Install it with: pkg install git" >&2
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "The working tree is not clean. Review and commit or remove changes before publishing." >&2
  git status --short >&2
  exit 1
fi

tracked_sensitive="$(git ls-files | grep -E '(^|/)\.env($|\.)|(^|/)(id_rsa|id_ed25519)$|\.(pem|key|p12|pfx)$' | grep -v -E '(^|/)\.env\.example$' || true)"
if [ -n "$tracked_sensitive" ]; then
  echo "Potential secret/credential files are tracked; refusing to publish:" >&2
  printf '%s\n' "$tracked_sensitive" >&2
  exit 1
fi

printf '\nUSEME GitHub publisher\n'
printf 'Create an EMPTY GitHub repository first (no README, licence or .gitignore).\n'
printf 'Recommended: keep it PRIVATE until ownership and third-party licences are reviewed.\n\n'
read -r -p 'GitHub repository URL (SSH or HTTPS): ' remote
case "$remote" in
  https://github.com/*/*|git@github.com:*/*)
    ;;
  *)
    echo "Enter a GitHub URL such as git@github.com:USERNAME/REPOSITORY.git" >&2
    exit 1
    ;;
esac

if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$remote"
else
  git remote add origin "$remote"
fi

git branch -M main
printf '\nRepository status:\n'
git status --short --branch
printf '\nPublishing branch main to GitHub...\n'
git push -u origin main
printf '\nPush completed. Confirm the repository page on GitHub.\n'
