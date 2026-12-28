#!/usr/bin/env bash
# Publishes the current JavaScript to installed APKs with EAS Update (no reinstall needed).
#   scripts/update.sh "what changed"            -> channel/environment "preview"
#   scripts/update.sh "what changed" production -> channel/environment "production"
# The Google Maps keys are "secret" variables on EAS, which EAS CLI cannot read on this machine.
# They are part of the app config, so without them the runtime fingerprint would not match the
# installed APK and the update would never arrive. Load them from .env instead.
set -euo pipefail
cd "$(dirname "$0")/.."
message="${1:?usage: scripts/update.sh \"message\" [preview|production]}"
target="${2:-preview}"
read_env() { grep "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '\r"'; }
export GOOGLE_MAPS_API_KEY_ANDROID="$(read_env GOOGLE_MAPS_API_KEY_ANDROID)"
export GOOGLE_MAPS_API_KEY_IOS="$(read_env GOOGLE_MAPS_API_KEY_IOS)"
if [[ -z "$GOOGLE_MAPS_API_KEY_ANDROID" || -z "$GOOGLE_MAPS_API_KEY_IOS" ]]; then
  echo "GOOGLE_MAPS_API_KEY_ANDROID / GOOGLE_MAPS_API_KEY_IOS missing in .env" >&2
  exit 1
fi
npx eas-cli@latest update --channel "$target" --environment "$target" --platform android --message "$message" --non-interactive
