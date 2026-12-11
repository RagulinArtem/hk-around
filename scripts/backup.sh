#!/usr/bin/env bash
# Consistent backup of SQLite + uploaded photos. Usage: ./scripts/backup.sh [dest_dir]
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${1:-./backups}"; mkdir -p "$DEST"
TS=$(date +%Y%m%d-%H%M%S)
# online, consistent SQLite snapshot (works while the app is running)
docker compose exec -T hk62 node -e "const D=require('better-sqlite3');new D('/app/data/hk62.sqlite',{readonly:true}).backup('/app/data/backup-tmp.sqlite').then(()=>console.log('db ok'))"
tar -czf "$DEST/hk62-$TS.tar.gz" -C data backup-tmp.sqlite uploads route.gpx 2>/dev/null || tar -czf "$DEST/hk62-$TS.tar.gz" -C data backup-tmp.sqlite route.gpx
rm -f data/backup-tmp.sqlite
echo "Backup: $DEST/hk62-$TS.tar.gz"
