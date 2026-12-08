#!/bin/sh
# Daily database backup. Run from the project folder. Keeps the last 14 copies.
cd "$(dirname "$0")/.." || exit 1
docker compose exec -T app node server/backup.mjs || exit 1
ls -1t backups/canine-*.sqlite 2>/dev/null | tail -n +15 | xargs -r rm --
# IMPORTANT: also copy ./backups to another place (another server, cloud drive) so one broken disk cannot lose everything.
