#!/usr/bin/env bash
# Пуш проекта на GitHub. Токен НЕ сохраняется в .git/config и не печатается в логи.
#   GITHUB_TOKEN=github_pat_xxx GITHUB_REPO=owner/repo bash scripts/push-github.sh
set -euo pipefail
cd "$(dirname "$0")/.."

: "${GITHUB_TOKEN:?нужен GITHUB_TOKEN}"
: "${GITHUB_REPO:?нужен GITHUB_REPO в формате owner/repo}"

REPO="${GITHUB_REPO#https://github.com/}"
REPO="${REPO%.git}"
BRANCH="${GITHUB_BRANCH:-main}"

echo "→ Репозиторий: https://github.com/$REPO (ветка $BRANCH)"
git branch -M "$BRANCH"
git remote remove origin 2>/dev/null || true
git remote add origin "https://x-access-token:${GITHUB_TOKEN}@github.com/${REPO}.git"

# push идёт с токеном в URL, но сразу после него URL очищается
if git push -u origin "$BRANCH"; then
  git remote set-url origin "https://github.com/${REPO}.git"
  echo "✓ Код запушен: https://github.com/$REPO"
else
  git remote set-url origin "https://github.com/${REPO}.git" 2>/dev/null || true
  echo "✗ Push не удался. Проверьте токен (Contents: read/write) и что репозиторий существует." >&2
  exit 1
fi

# Проверка через API (токен только в заголовке, в логах не светится)
STATUS=$(curl -sS -o /tmp/gh-check.json -w '%{http_code}' \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" \
  -H 'Accept: application/vnd.github+json' \
  -H 'User-Agent: ozon-santa-deploy' \
  "https://api.github.com/repos/${REPO}")
if [ "$STATUS" = "200" ]; then
  python3 -c "import json;d=json.load(open('/tmp/gh-check.json'));print('✓ GitHub:',d['html_url'],'| default_branch:',d['default_branch'],'| private:',d['private'])"
else
  echo "! GitHub API вернул $STATUS (код уже запушен, это не критично)"
fi
rm -f /tmp/gh-check.json
unset GITHUB_TOKEN
