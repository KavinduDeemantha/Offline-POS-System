#!/usr/bin/env bash
set -Eeuo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to an empty PostgreSQL restore target}"
: "${AGE_BACKUP_IDENTITY:?Set AGE_BACKUP_IDENTITY to the path of the private age identity file}"
: "${BACKUP_BUCKET:?Set BACKUP_BUCKET}"
: "${BACKUP_ENDPOINT:?Set BACKUP_ENDPOINT}"
: "${BACKUP_OBJECT_KEY:?Set BACKUP_OBJECT_KEY, for example daily/darimac-20261129T022300Z.dump.age}"
: "${BACKUP_ACCESS_KEY_ID:?Set BACKUP_ACCESS_KEY_ID}"
: "${BACKUP_SECRET_ACCESS_KEY:?Set BACKUP_SECRET_ACCESS_KEY}"

export AWS_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="auto"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
encrypted="$tmp_dir/backup.dump.age"
dump="$tmp_dir/backup.dump"
remote="s3://$BACKUP_BUCKET/$BACKUP_OBJECT_KEY"

aws --endpoint-url "$BACKUP_ENDPOINT" s3 cp --only-show-errors "$remote" "$encrypted"
age --decrypt --identity "$AGE_BACKUP_IDENTITY" --output "$dump" "$encrypted"
pg_restore --list "$dump" >/dev/null
echo "Restoring verified archive $BACKUP_OBJECT_KEY into the configured target. The target must be empty."
pg_restore --exit-on-error --no-owner --no-privileges --dbname="$DATABASE_URL" "$dump"
echo "Restore finished. Run the application smoke checks before switching traffic."
