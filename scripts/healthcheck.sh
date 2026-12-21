#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.."
for svc in mosquitto backend simulator; do
  if ! docker compose ps --status running --services | grep -qx "$svc"; then
    echo "FAIL: $svc not running"; exit 1
  fi
done
if curl -fs http://localhost:3000/health | grep -q '"status":"OK"'; then
  echo "OK: backend healthy"
else
  echo "FAIL: /health"; exit 1
fi
