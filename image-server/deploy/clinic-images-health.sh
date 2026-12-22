#!/bin/bash
set -u

FAIL_FILE=/run/clinic-images-health.fails
MAX_FAILS=6

fails=0
if [[ -f "$FAIL_FILE" ]]; then
  fails=$(cat "$FAIL_FILE" 2>/dev/null || echo 0)
fi

ok=1
if ! curl -fsS -m 4 http://127.0.0.1:8080/health | grep -q '"ok":true'; then
  ok=0
fi
if ! systemctl is-active --quiet clinic-images; then
  ok=0
fi
if ! systemctl is-active --quiet caddy; then
  ok=0
fi

if [[ "$ok" -eq 1 ]]; then
  echo 0 > "$FAIL_FILE"
  exit 0
fi

fails=$((fails + 1))
echo "$fails" > "$FAIL_FILE"
logger -t clinic-images-health "health check failed ($fails/$MAX_FAILS); restarting image services"
systemctl restart clinic-images caddy || true

if [[ "$fails" -ge "$MAX_FAILS" ]]; then
  logger -t clinic-images-health "health check still failing after restarts; rebooting"
  echo 0 > "$FAIL_FILE"
  /sbin/reboot
fi
