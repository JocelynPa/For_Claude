#!/usr/bin/env bash
# Daily logical backup of the Sentinel Mode Postgres database — runs
# `pg_dump` *inside* the running `postgres` container (no client tools
# needed on the NAS host itself) and writes the result to an ordinary
# shared folder, deliberately NOT inside Docker's own volume storage
# (@docker/volumes/...).
#
# That distinction matters: a NAS storage-pool migration silently lost the
# Docker-managed `postgres-data` volume once already (Docker just created a
# fresh empty one with the same name, with no warning) — but it doesn't
# touch ordinary shared folders, and a shared folder is also what
# Synology's Hyper Backup/Cloud Sync can actually see and back up off the
# NAS, unlike the hidden @docker volume path.
#
# Schedule via the NAS's own Task Scheduler (daily), same pattern as
# update-route53-ip.sh — see deploy/README.md §14.
set -euo pipefail

cd "$(dirname "$0")"

BACKUP_DIR="/volume1/docker/backups/postgres"
RETENTION_DAYS=14
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
FILE="${BACKUP_DIR}/tesla_companion-${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

docker compose exec -T postgres pg_dump -U tesla_companion tesla_companion | gzip > "${FILE}"

# Fails loudly on an empty/truncated dump instead of silently keeping a
# useless backup file around (and masking the fact that today's backup
# didn't actually work).
if [ ! -s "${FILE}" ]; then
  echo "Backup failed or produced an empty file: ${FILE}" >&2
  rm -f "${FILE}"
  exit 1
fi

find "${BACKUP_DIR}" -name 'tesla_companion-*.sql.gz' -mtime "+${RETENTION_DAYS}" -delete

echo "Backup written to ${FILE} ($(du -h "${FILE}" | cut -f1))"
