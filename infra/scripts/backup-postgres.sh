#!/usr/bin/env bash
set -Eeuo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to the PostgreSQL database to back up}"
: "${AGE_BACKUP_RECIPIENT:?Set AGE_BACKUP_RECIPIENT to an age public recipient}"
: "${BACKUP_BUCKET:?Set BACKUP_BUCKET to a private object-storage bucket}"
: "${BACKUP_ENDPOINT:?Set BACKUP_ENDPOINT to the S3-compatible endpoint URL}"
: "${BACKUP_ACCESS_KEY_ID:?Set BACKUP_ACCESS_KEY_ID}"
: "${BACKUP_SECRET_ACCESS_KEY:?Set BACKUP_SECRET_ACCESS_KEY}"

export AWS_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION="auto"

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
artifact="$tmp_dir/darimac-$timestamp.dump.age"

echo "Creating encrypted PostgreSQL custom-format backup at $timestamp"
pg_dump --format=custom --dbname="$DATABASE_URL" | age --recipient "$AGE_BACKUP_RECIPIENT" --output "$artifact"
test -s "$artifact"

upload_and_verify() {
  local key="$1"
  local downloaded="$tmp_dir/verify-$(basename "$key")"
  local remote="s3://$BACKUP_BUCKET/$key"
  aws --endpoint-url "$BACKUP_ENDPOINT" s3 cp --only-show-errors "$artifact" "$remote"
  aws --endpoint-url "$BACKUP_ENDPOINT" s3 cp --only-show-errors "$remote" "$downloaded"
  local local_sum remote_sum
  local_sum="$(sha256sum "$artifact" | awk '{print $1}')"
  remote_sum="$(sha256sum "$downloaded" | awk '{print $1}')"
  if [[ "$local_sum" != "$remote_sum" ]]; then
    echo "Backup verification failed for $key" >&2
    return 1
  fi
  echo "Verified s3 object $key (sha256 $local_sum)"
}

daily_key="daily/darimac-$timestamp.dump.age"
upload_and_verify "$daily_key"

if [[ "$(date -u +%u)" == "7" ]]; then
  weekly_key="weekly/darimac-$(date -u +%G-W%V)-$timestamp.dump.age"
  upload_and_verify "$weekly_key"
fi

prune_prefix() {
  local prefix="$1" keep="$2"
  mapfile -t keys < <(aws --endpoint-url "$BACKUP_ENDPOINT" s3api list-objects-v2 \
    --bucket "$BACKUP_BUCKET" --prefix "$prefix" --query 'Contents[].Key' --output text \
    | tr '\t' '\n' | sed '/^None$/d' | sort -r)
  local index
  for ((index=keep; index<${#keys[@]}; index++)); do
    echo "Removing expired verified backup ${keys[index]}"
    aws --endpoint-url "$BACKUP_ENDPOINT" s3api delete-object --bucket "$BACKUP_BUCKET" --key "${keys[index]}" >/dev/null
  done
}

# Retention runs only after at least one newly uploaded object was downloaded and verified.
prune_prefix 'daily/' 7
prune_prefix 'weekly/' 4
