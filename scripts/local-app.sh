#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
service=money-manager-local.service
port=46381
if [[ "${2:-}" == --dev ]]; then export MONEY_MANAGER_DEV=1; fi
if [[ "${MONEY_MANAGER_DEV:-0}" == 1 || "${1:-}" == develop ]]; then port=46382; fi
url="http://127.0.0.1:$port"

notify() {
  if [[ "${MONEY_MANAGER_NO_GUI:-0}" != 1 ]]; then
    notify-send --app-name='Money Manager' 'Money Manager' "$1" 2>/dev/null || true
  fi
}

fail() {
  printf '%s\n' "$1" >&2
  if [[ "${MONEY_MANAGER_NO_GUI:-0}" != 1 ]]; then
    zenity --error --title='Money Manager' --text="$1" 2>/dev/null || true
  fi
  exit 1
}

ready() {
  curl --noproxy '*' --silent --fail --max-time 2 "$url/" -o /dev/null &&
    curl --noproxy '*' --silent --fail --max-time 2 "$url/api/snapshot" -o /dev/null
}

start_with_progress() {
  if systemctl --user is-active --quiet "$service" && ready; then
    return
  fi
  zenity --progress --title='Money Manager' --text='Starting Money Manager...' \
    --pulsate --no-cancel --width=380 </dev/null &
  local progress_pid=$!
  local result=0
  MONEY_MANAGER_NO_GUI=1 bash "$project_dir/scripts/local-app.sh" start || result=$?
  kill "$progress_pid" 2>/dev/null || true
  wait "$progress_pid" 2>/dev/null || true
  (( result == 0 )) || fail 'Money Manager could not start. Details are in journalctl --user -u money-manager-local.service.'
}

case "${1:-manage}" in
  manage)
    systemctl --user show-environment >/dev/null 2>&1 ||
      fail 'Cannot reach your desktop session. Run this from your Linux Applications menu.'
    while true; do
      if systemctl --user is-active --quiet "$service"; then
        state='Money Manager is running locally.'
        open_label='Open App'
      else
        state='Money Manager is stopped.'
        open_label='Start App'
      fi
      choice=''
      result=0
      choice=$(zenity --question --title='Money Manager' --width=420 \
        --icon=money-manager-local \
        --text="$state" \
        --ok-label="$open_label" --cancel-label='Close' --extra-button='Stop App') || result=$?
      # Zenity extra buttons can return Cancel's status with the button label.
      if [[ "$choice" == 'Stop App' ]]; then
        bash "$project_dir/scripts/local-app.sh" stop
        exit
      fi
      case "$result" in
        0) ;;
        1|5) exit 0 ;;
        *) fail 'The Money Manager control window could not open.' ;;
      esac
      start_with_progress
      xdg-open "$url" || fail "The app is running. Open $url in your browser."
    done
    ;;
  develop)
    cd -- "$project_dir"
    npm run dev:api &
    api_pid=$!
    npm run dev -- --host 0.0.0.0 --port 46382 --strictPort &
    web_pid=$!
    cleanup() {
      kill "$api_pid" "$web_pid" 2>/dev/null || true
      wait "$api_pid" "$web_pid" 2>/dev/null || true
    }
    trap cleanup EXIT
    trap 'exit 0' TERM INT
    # Restart the service if either development process exits unexpectedly.
    wait -n "$api_pid" "$web_pid"
    exit 1
    ;;
  serve)
    cd -- "$project_dir"
    npm run build
    exec npm start
    ;;
  open|start|stop|status)
    systemctl --user show-environment >/dev/null 2>&1 ||
      fail 'Cannot reach your desktop session. Run this from your Linux Applications menu.'
    if [[ "${1:-open}" == status ]]; then
      systemctl --user status "$service" --no-pager
      exit
    fi
    # Serialize rapid clicks, including Stop while the initial build is running.
    exec 9>"${XDG_RUNTIME_DIR:?}/money-manager-local-launcher.lock"
    flock 9
    if [[ "${1:-open}" == stop ]]; then
      systemctl --user stop "$service" || fail 'Money Manager could not be stopped.'
      if curl --noproxy '*' --silent --max-time 2 "$url/" -o /dev/null; then
        fail "The launcher service stopped, but another server still responds on port $port."
      fi
      notify 'Stopped. Your saved ledger remains on this computer.'
      exit
    fi
    if ! systemctl --user is-active --quiet "$service"; then
      # Do not open an unrelated server or terminate a manually started one.
      if curl --noproxy '*' --silent --max-time 2 "$url/" -o /dev/null; then
        fail "Port $port is already in use. Close the server using that port, then open Money Manager again."
      fi
      notify 'Starting the local app. Your browser will open when it is ready.'
      systemctl --user start "$service" || fail 'Money Manager could not start. Check the local service log.'
    fi
    deadline=$((SECONDS + 180))
    until ready; do
      systemctl --user is-active --quiet "$service" ||
        fail 'Money Manager stopped during startup. Details are in journalctl --user -u money-manager-local.service.'
      if (( SECONDS >= deadline )); then
        systemctl --user stop "$service"
        fail 'Startup took too long. Details are in journalctl --user -u money-manager-local.service.'
      fi
      sleep 1
    done
    if [[ "${1:-open}" == open ]]; then
      xdg-open "$url" 9>&- || fail "The app is running. Open $url in your browser."
    fi
    ;;
  *)
    fail 'Usage: local-app.sh [manage|open|start|stop|status|serve|develop] [--dev]'
    ;;
esac
