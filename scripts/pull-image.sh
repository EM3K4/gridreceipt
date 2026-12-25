#!/usr/bin/env bash
# Downloads a Docker image, retrying when the registry or network fails temporarily.
#
# Usage: bash scripts/pull-image.sh <image>
#
# Makes one attempt and up to three retries, waiting longer each time. Any other error, such as a
# missing image, stops at once. On failure it prints Docker's output and exits with Docker's status.
set -euo pipefail

image="${1:?usage: pull-image.sh <image>}"
delays=(15 30 60) # Seconds before each retry.

if docker image inspect "$image" >/dev/null 2>&1; then
  echo "The image is already on this computer."
  exit 0
fi

# Status codes are matched only next to words, because an image digest can contain "429".
transient='toomanyrequests|too many requests|rate exceeded|rate limit'
transient+='|status( code)?:? (429|5[0-9][0-9])|(500 internal server error|502 bad gateway|503 service unavailable|504 gateway time-?out)'
transient+='|timeout|timed out|deadline exceeded|connection reset|connection refused|network is unreachable'
transient+='|no such host|temporary failure in name resolution|server misbehaving|unexpected eof|: eof'
# Docker itself not running can look like a network error, but waiting won't fix it.
permanent='docker daemon|error during connect'

attempts=$((${#delays[@]} + 1))
for ((attempt = 1; attempt <= attempts; attempt++)); do
  echo "Downloading the image (attempt $attempt of $attempts)"
  status=0
  output="$(docker pull "$image" 2>&1)" || status=$?
  if [ "$status" -eq 0 ]; then
    echo "Downloaded."
    exit 0
  fi
  printf '%s\n' "$output" >&2

  if grep -qiE "$permanent" <<<"$output" || ! grep -qiE "$transient" <<<"$output"; then
    echo "The download failed with an error that retrying won't fix." >&2
    exit "$status"
  fi
  if ((attempt < attempts)); then
    echo "The registry or network failed temporarily. Trying again in ${delays[attempt - 1]} seconds." >&2
    sleep "${delays[attempt - 1]}"
  fi
done

echo "The download still failed after $attempts attempts." >&2
exit "$status"
