#!/usr/bin/env bash
# Export the clean public code of Sides to the public GitHub repo (Redox-Coding/sides-app), scan it for secrets, commit and push.
# Never copies: .env files, *.bak backups, referencia/ (except a few screenshots), auditoria/, datos/, internal notes,
# node_modules, build output, devnet keypairs or anything under ~/.config. Aborts if the secret scanner finds anything.
# Usage: tools/exportar_repo_publico.sh [--no-push] [checkout_dir]
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
PUSH=1; if [ "${1:-}" = "--no-push" ]; then PUSH=0; shift; fi
DEST="${1:-$HOME/.local/share/sides-publico/sides-app}"
REPO="Redox-Coding/sides-app"
if [ ! -d "$DEST/.git" ]; then mkdir -p "$(dirname "$DEST")"; gh repo clone "$REPO" "$DEST" -- --quiet; fi
git -C "$DEST" pull --quiet --rebase origin main
# start from a clean tree (keep .git), then copy an allow-list
find "$DEST" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
copy() { mkdir -p "$DEST/$(dirname "$1")"; cp -p "$SRC/$1" "$DEST/$1"; }
for f in "$SRC"/api/*.js; do copy "api/$(basename "$f")"; done
for f in index.html app.js real.js pay.js config.js sw.js manifest.webmanifest leaflet.js leaflet.css terms.html privacy.html; do copy "web/$f"; done
mkdir -p "$DEST/web/icons" && cp -p "$SRC"/web/icons/*.png "$DEST/web/icons/"
for f in privy-login/build.mjs privy-login/package.json privy-login/package-lock.json privy-login/src/main.jsx; do copy "$f"; done
for f in programa/Anchor.toml programa/Cargo.toml programa/Cargo.lock programa/package.json programa/package-lock.json programa/tsconfig.json programa/README.md programa/TECNICO.md \
         programa/programs/sides_escrow/Cargo.toml programa/programs/sides_escrow/src/lib.rs programa/tests/sides_escrow.ts programa/scripts/devnet_demo.cjs programa/.gitignore; do copy "$f"; done
for f in "$SRC"/supabase/*.sql; do copy "supabase/$(basename "$f")"; done
for f in tools/dev_server.js tools/escanear_secretos.js tools/probar_api_v12.js tools/probar_real_v12.py tools/probar_modo_v13.py tools/test_helper_v10.js tools/probar_api_v10.js tools/exportar_repo_publico.sh; do copy "$f"; done
copy .github/workflows/programa.yml
for f in vercel.json package.json package-lock.json; do copy "$f"; done
cp -p "$SRC/publico/README.md" "$DEST/README.md"; cp -p "$SRC/publico/.env.example" "$DEST/.env.example"
mkdir -p "$DEST/docs/screenshots"
for f in 80_vender_eur_iphone 80_market_eur_android 80_ficha_eur_android 80_checkout_tokens_iphone 80_cotizacion_iphone 80_checkout_vacio_android 80_checkout_preview_android 80_pedido_pagado_android 90_test_cotizacion_iphone 90_confirmar_real_iphone 90_real_checkout_iphone 91_modo_test 91_modo_real; do
  if [ -f "$SRC/referencia/$f.png" ]; then cp -p "$SRC/referencia/$f.png" "$DEST/docs/screenshots/"; fi; done
cat > "$DEST/.gitignore" <<'EOF'
.env
.env.*
!.env.example
node_modules/
.vercel/
web/privy/
referencia/
*.bak*
*.key
*.pem
id.json
*keypair*.json
programa/target/
__pycache__/
EOF
# guard: no backup files, env files or keypair-looking json
if find "$DEST" -path "$DEST/.git" -prune -o \( -name '*.bak*' -o -name '.env' -o -name '*.env' -o -name '*keypair*' -o -name 'devnet-*.json' \) -print | grep -q .; then echo "ABORT: forbidden file in export"; exit 1; fi
cd "$DEST"
node "$SRC/tools/escanear_secretos.js" "$DEST"   # exits 1 (and aborts) on any hit
git add -A
if git diff --cached --quiet; then echo "nothing new to commit"; else
git -c user.name="Redox-Coding" -c user.email="Redox-Coding@users.noreply.github.com" commit --quiet -m "${EXPORT_MSG:-Sync from private repo: Pay with any token (hackathon)}"; fi
git log --oneline -1
if [ "$PUSH" = 1 ]; then git push --quiet origin main && echo "pushed to $REPO"; else echo "not pushed (--no-push)"; fi
