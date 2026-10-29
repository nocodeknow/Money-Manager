#!/usr/bin/env bash
# Use Brave's existing profile/runtime; no separate browser installation/profile.
set -euo pipefail
url="${1:?Expected the local Money Manager URL}"
case "$url" in
  http://127.0.0.1:46381|http://127.0.0.1:46382) ;;
  *) printf '%s\n' 'Expected a local Money Manager URL.' >&2; exit 1 ;;
esac
for browser in brave-browser brave-browser-stable brave; do
  if command -v "$browser" >/dev/null 2>&1; then
    exec "$browser" --app="$url" --start-fullscreen
  fi
done
if command -v flatpak >/dev/null 2>&1 && flatpak info com.brave.Browser >/dev/null 2>&1; then
  exec flatpak run com.brave.Browser --app="$url" --start-fullscreen
fi
printf '%s\n' 'Brave is not installed. Install Brave to open the Money Manager app window.' >&2
exit 1
