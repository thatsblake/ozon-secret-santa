#!/usr/bin/env bash
# Полный деплой в один заход: создать репозиторий → запушить → создать сервис на Render.
#   GITHUB_TOKEN=github_pat_xxx bash scripts/deploy.sh
# Необязательно: GITHUB_REPO (по умолчанию ozon-secret-santa), GITHUB_OWNER, RENDER_API_KEY, RENDER_OWNER_ID
set -euo pipefail
cd "$(dirname "$0")/.."

: "${GITHUB_TOKEN:?нужен GITHUB_TOKEN (fine-grained PAT, Contents: read/write, Administration: read/write для создания репо)}"
NAME="${GITHUB_REPO_NAME:-ozon-secret-santa}"
BRANCH="${GITHUB_BRANCH:-main}"
API="https://api.github.com"

gh_api() { # method path [body]
  local m="$1" p="$2" b="${3:-}"
  if [ -n "$b" ]; then
    curl -sS -X "$m" -H "Authorization: Bearer ${GITHUB_TOKEN}" -H 'Accept: application/vnd.github+json' \
      -H 'X-GitHub-Api-Version: 2022-11-28' -H 'User-Agent: ozon-santa-deploy' \
      -H 'Content-Type: application/json' -d "$b" "$API$p"
  else
    curl -sS -X "$m" -H "Authorization: Bearer ${GITHUB_TOKEN}" -H 'Accept: application/vnd.github+json' \
      -H 'X-GitHub-Api-Version: 2022-11-28' -H 'User-Agent: ozon-santa-deploy' "$API$p"
  fi
}

echo "→ 1/3 Кто я на GitHub…"
ME=$(gh_api GET /user)
LOGIN=$(printf '%s' "$ME" | python3 -c 'import sys,json;d=json.load(sys.stdin);print(d.get("login",""))')
[ -n "$LOGIN" ] || { echo "✗ Токен не принят: $ME" >&2; exit 1; }
OWNER="${GITHUB_OWNER:-$LOGIN}"
REPO="$OWNER/$NAME"
echo "  аккаунт: $LOGIN → репозиторий $REPO"

echo "→ 2/3 Создаю репозиторий (если его нет)…"
CODE=$(curl -sS -o /tmp/ghrepo.json -w '%{http_code}' -X POST \
  -H "Authorization: Bearer ${GITHUB_TOKEN}" -H 'Accept: application/vnd.github+json' \
  -H 'X-GitHub-Api-Version: 2022-11-28' -H 'User-Agent: ozon-santa-deploy' \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"${NAME}\",\"private\":${GITHUB_PRIVATE:-false},\"description\":\"Ozon Secret Santa — Тайный Санта для команды\",\"has_issues\":true,\"has_wiki\":false}" \
  "$API/user/repos" 2>/dev/null || echo 000)
case "$CODE" in
  201) echo "  ✓ создан https://github.com/$REPO" ;;
  422) echo "  • уже существует, использую его" ;;
  *) echo "  ! GitHub ответил $CODE: $(head -c 300 /tmp/ghrepo.json)" ;;
esac
rm -f /tmp/ghrepo.json

echo "→ 3/3 Push…"
GITHUB_TOKEN="$GITHUB_TOKEN" GITHUB_REPO="$REPO" GITHUB_BRANCH="$BRANCH" bash scripts/push-github.sh

if [ -n "${RENDER_API_KEY:-}" ]; then
  echo
  GITHUB_TOKEN="$GITHUB_TOKEN" RENDER_API_KEY="$RENDER_API_KEY" GITHUB_REPO="$REPO" GITHUB_BRANCH="$BRANCH" \
    RENDER_OWNER_ID="${RENDER_OWNER_ID:-}" node scripts/create-render-service.js
else
  echo
  echo "Код на GitHub. Осталось поднять Render:"
  echo "  Вариант 1 (2 клика): dashboard.render.com → New → Blueprint → выбрать ${REPO} (render.yaml уже в репо)."
  echo "  Вариант 2 (API):     RENDER_API_KEY=... GITHUB_REPO=${REPO} node scripts/create-render-service.js"
fi
unset GITHUB_TOKEN
