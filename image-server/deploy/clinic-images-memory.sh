#!/bin/bash
set -u

avail_kb=$(awk '/MemAvailable:/ {print $2}' /proc/meminfo)
uptime_s=$(cut -d. -f1 /proc/uptime)

if [[ -z "$avail_kb" ]]; then
  exit 0
fi

# Skip the first two minutes after boot while services settle.
if [[ "$uptime_s" -lt 120 ]]; then
  exit 0
fi

if [[ "$avail_kb" -lt 25000 ]]; then
  logger -t clinic-images-memory "MemAvailable ${avail_kb}kB is critically low; rebooting"
  /sbin/reboot
  exit 0
fi

if [[ "$avail_kb" -lt 70000 ]]; then
  logger -t clinic-images-memory "MemAvailable ${avail_kb}kB is low; restarting clinic-images"
  systemctl restart clinic-images || true
fi
