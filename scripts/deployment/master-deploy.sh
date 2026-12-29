#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "ERROR: Not a Git repository."
  exit 1
}
cd "$ROOT"

STAMP="$(date +%Y%m%d-%H%M%S)"
REPORT="reports/deployment/master-deploy-$STAMP.txt"
mkdir -p reports/deployment

exec > >(tee -a "$REPORT") 2>&1

fail() {
  echo
  echo "DEPLOYMENT BLOCKED: $1"
  echo "Report: $REPORT"
  exit 1
}

echo "================================================"
echo "       USEME MASTER DEPLOYMENT"
echo "================================================"
echo "Date: $(date)"
echo "Repository: $ROOT"
echo "Report: $REPORT"

echo
echo "===== 1. ENVIRONMENT ====="
node --version || fail "Node.js unavailable"
npm --version || fail "npm unavailable"
git --version || fail "Git unavailable"

echo
echo "===== 2. APPLICATION CONFIGURATION ====="
node -e "
const p=require('./package.json');
console.log(JSON.stringify({
 name:p.name,
 scripts:p.scripts,
 dependencies:p.dependencies,
 devDependencies:p.devDependencies
},null,2));
" || fail "Cannot inspect package.json"

echo
echo "===== 3. DEPENDENCY INSTALLATION ====="
npm install || fail "Dependency installation failed"

echo
echo "===== 4. PRISMA DISCOVERY ====="
if ! npm ls prisma @prisma/client --depth=0; then
  echo "Prisma packages are not both installed."
  echo "No automatic package changes will be made."
  fail "Prisma installation must be configured and reviewed first"
fi

SCHEMA="$(find . -path './node_modules' -prune -o \
  -path './.git' -prune -o -name schema.prisma -print -quit)"

if [ -z "$SCHEMA" ]; then
  fail "No Prisma schema found. Database migration cannot be assumed."
fi

echo "Schema: $SCHEMA"

npx prisma validate || fail "Prisma schema validation failed"
npx prisma generate || fail "Prisma client generation failed"

echo
echo "===== 5. DATABASE SAFETY CHECK ====="
if [ -z "${DATABASE_URL:-}" ]; then
  fail "DATABASE_URL is not configured. Set production PostgreSQL URL securely."
fi

case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) fail "Production DATABASE_URL must use PostgreSQL." ;;
esac

echo "PostgreSQL URL configured (credentials hidden)."

echo
echo "===== 6. FULL APPLICATION TEST SUITE ====="
set +e
npm test
TEST_EXIT=$?
set -e

if [ "$TEST_EXIT" -ne 0 ]; then
  fail "Full npm test suite failed. No deployment performed."
fi

echo "FULL TEST SUITE PASSED."

echo
echo "===== 7. PRISMA MIGRATION REVIEW ====="
if [ ! -d prisma/migrations ] && \
   [ ! -d "$(dirname "$SCHEMA")/migrations" ]; then
  fail "Migration directory not found. Create and review migrations before deployment."
fi

echo "Migration files:"
find . -path './node_modules' -prune -o \
  -path './.git' -prune -o -path '*/migrations/*' -type f -print

echo
echo "===== 8. PRODUCTION BUILD ====="
node -e "
const p=require('./package.json');
if (!p.scripts || !p.scripts.build) process.exit(2);
" || fail "No build script configured in package.json"

npm run build || fail "Production build failed"

echo
echo "===== 9. GITHUB SAFETY CHECK ====="
REMOTE="$(git remote get-url origin 2>/dev/null || true)"
[ -n "$REMOTE" ] || fail "GitHub origin remote not configured."

case "$REMOTE" in
  *github.com*) echo "GitHub remote: $REMOTE" ;;
  *) fail "Origin is not GitHub." ;;
esac

if [ -n "$(git status --porcelain)" ]; then
  echo "Uncommitted changes detected:"
  git status --short
  fail "Commit and review changes before deployment. Nothing was pushed."
fi

BRANCH="$(git branch --show-current)"
[ -n "$BRANCH" ] || fail "Cannot identify current branch."

echo "Branch: $BRANCH"
echo "Commit: $(git rev-parse HEAD)"

echo
echo "===== 10. DEPLOYMENT PROVIDER ====="
echo "No hosting provider has been configured by this script."
echo "Prisma ORM does not host the USEME application."
echo "Configure a hosting provider and its deployment integration."
echo "No production migration or live deployment has been attempted."

echo
echo "===== FINAL STATUS ====="
echo "Application tests: PASSED"
echo "Prisma validation: PASSED"
echo "Prisma generation: PASSED"
echo "Build: PASSED"
echo "Live deployment: NOT PERFORMED"
echo "Production migration: NOT PERFORMED"
echo "Report: $REPORT"
echo "================================================"
