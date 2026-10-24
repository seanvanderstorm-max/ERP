#!/usr/bin/env bash
# Waits up to ~4 minutes for the RoofUs app container to report healthy, printing progress every
# 30 s; on failure prints container state and recent logs. Runs on the server so no shell quoting
# has to survive the trip from Windows PowerShell.
set -uo pipefail
cd /opt/roofus/repo
C=(timeout 20 docker compose -f deploy/compose.yaml --env-file /opt/roofus/.env)
s=unknown
for i in $(seq 1 48); do
  s=$("${C[@]}" ps --format '{{.Health}}' app 2>/dev/null | head -n1)
  if [ "$s" = "healthy" ]; then echo "app healthy after $((i*5)) s"; "${C[@]}" ps; exit 0; fi
  if [ $((i % 6)) -eq 0 ]; then echo "still waiting ($((i*5)) s): app=${s:-starting}"; "${C[@]}" logs --tail=3 app caddy 2>&1 | tail -n 6; fi
  sleep 5
done
echo "app did not become healthy; state: ${s:-unknown}"
"${C[@]}" ps
"${C[@]}" logs --tail=60 app caddy dex db
exit 1
