#!/usr/bin/env bash
# End to end, with real data: the plugin linked into a sandboxed Kiosko
# (docs/sandbox.md of Kiosko), a virtual 1280×480 screen with the «Sky» page
# around a place you give, and the alerts' source on with wide thresholds so
# a real plane raises one. It saves the screen's frames, the alerts raised
# (acknowledged as they come, so the radar stays in sight), and the CPU time
# Kiosko spent with the radar moving and with it still (in $E2E_OUT, or the
# sandbox's out/).
#
#   scripts/e2e-sandbox.sh <kiosko checkout> <port> <lat> <lon> [minutes per phase, default 3] [window: n, ne, e…]
#
# It asks adsb.lol at the pace its quota allows (one question every few
# minutes without a key). Run it under a memory cap:
#   systemd-run --user --scope -q -p MemoryMax=6G -p MemorySwapMax=0 scripts/e2e-sandbox.sh …
set -euo pipefail
[ $# -ge 4 ] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
kiosko="$(cd "$1" && pwd)"; port="$2"; lat="$3"; lon="$4"; minutes="${5:-3}"; window="${6:-}"
winjson=""; [ -z "$window" ] || winjson=", \"window\": \"$window\""
plugin="$(cd "$(dirname "$0")/.." && pwd)"
dir="$(mktemp -d "${TMPDIR:-/tmp}/flights-e2e-XXXXXX")"
out="${E2E_OUT:-$dir/out}"; mkdir -p "$out"
cli=(node --conditions=source "$kiosko/packages/server/src/cli.ts")

config() { # $1: the radar's motion
  cat > "$dir/config.json" <<EOF
{
  "version": 1, "locale": "es", "theme": "midnight",
  "location": { "latitude": $lat, "longitude": $lon, "name": "e2e" },
  "sources": {
    "flights/sky": { "radiusKm": 120$winjson },
    "flights/overhead": { "background": true, "maxDistanceKm": 50, "maxAltitude": 15000, "cooldownMs": 3600000 }
  },
  "screens": [{
    "id": "sky", "name": "Sky", "enabled": true, "width": 1280, "height": 480, "device": { "driver": "virtual" }, "maxFps": 12,
    "pixelShift": { "enabled": false, "amplitude": 0, "periodMs": 480000 },
    "pages": [{
      "id": "sky", "name": "Sky", "enabled": true, "grid": { "cols": 20, "rows": 10, "gap": 8, "padding": 8 },
      "tiles": [
        { "id": "t1", "x": 0, "y": 0, "w": 8, "h": 10, "chrome": "card", "widgets": [{ "id": "radar", "type": "flights/radar", "options": { "motion": "$1" } }] },
        { "id": "t2", "x": 8, "y": 0, "w": 12, "h": 5, "chrome": "card", "widgets": [{ "id": "closest", "type": "flights/closest", "options": {} }] },
        { "id": "t3", "x": 8, "y": 5, "w": 12, "h": 5, "chrome": "card", "widgets": [{ "id": "list", "type": "flights/list", "options": { "layout": "detailed" } }] }
      ]
    }]
  }]
}
EOF
}

# CPU ticks of a process and its children (an isolated plugin runs in a process of its own).
cputicks() {
  local total=0 p
  for p in "$1" $(pgrep -P "$1" || true); do
    [ "$p" = "$1" ] || { total=$((total + $(cputicks "$p"))); continue; }
    total=$((total + $(awk '{ print $14 + $15 }' "/proc/$p/stat" 2>/dev/null || echo 0)))
  done
  echo "$total"
}

# The alerts on screen: the first one's frame kept, each kept (a JSON line) and acknowledged.
ack() {
  local ids
  ids=$(curl -fsS "http://127.0.0.1:$port/api/alerts" 2>/dev/null | node -e '
    const fs = require("fs");
    const a = JSON.parse(fs.readFileSync(0, "utf8")).alerts ?? [];
    for (const x of a) fs.appendFileSync(process.argv[1], JSON.stringify(x) + "\n");
    for (const x of a) console.log(encodeURIComponent(x.id));' "$out/alerts.jsonl") || true
  [ -n "$ids" ] || return 0
  [ -e "$out/sky-alert.png" ] || curl -fsS "http://127.0.0.1:$port/api/screens/sky/frame.png" -o "$out/sky-alert.png" || true
  for id in $ids; do curl -fsS -X POST -H "X-Kiosko: 1" "http://127.0.0.1:$port/api/alerts/$id/ack" >/dev/null 2>&1 || true; done
}

phase() { # $1: motion, $2: label
  config "$1"
  # A new Kiosko has no planes yet: let it ask at once rather than at the quota's pace.
  find "$dir" -name adsblol-quota.json -delete 2>/dev/null || true
  KIOSKO_SANDBOX="$dir" "${cli[@]}" plugins link "$plugin" >/dev/null
  /datos/tmp/kiosko-sandbox.sh "$kiosko" "$port" "$dir" -- --config "$dir/config.json" > "$dir/kiosko-$2.log" 2>&1 &
  local pid=$!
  for _ in $(seq 60); do curl -fsS "http://127.0.0.1:$port/api/version" >/dev/null 2>&1 && break; sleep 1; done
  sleep 20 # the first answer and the first routes
  local t0 c0; t0=$(date +%s.%N); c0=$(cputicks "$pid")
  local end=$(( $(date +%s) + minutes * 60 )) n=0
  while [ "$(date +%s)" -lt "$end" ]; do
    n=$((n + 1))
    ack
    [ $((n % 6)) -eq 1 ] && curl -fsS "http://127.0.0.1:$port/api/screens/sky/frame.png" -o "$out/sky-$2-$n.png" || true
    sleep 10
  done
  local t1 c1; t1=$(date +%s.%N); c1=$(cputicks "$pid")
  echo "$2: $(echo "($c1 - $c0) / $(getconf CLK_TCK) / ($t1 - $t0) * 100" | bc -l | xargs printf '%.1f')% of one core over $(echo "$t1 - $t0" | bc | xargs printf '%.0f') s" | tee -a "$out/cpu.txt"
  curl -fsS "http://127.0.0.1:$port/api/screens/sky/frame.png" -o "$out/sky-$2.png" || true
  curl -fsS "http://127.0.0.1:$port/api/state" -o "$dir/state-$2.json" || true
  kill "$pid"; wait "$pid" 2>/dev/null || true
}

echo "sandbox: $dir"
: > "$out/cpu.txt"
phase smooth moving
phase still still
grep -h "adsb.lol\|flights" "$dir"/kiosko-*.log | tail -20 > "$out/log.txt" || true
find "$dir" -path "*flights*" -name "*.json" ! -name config.json ! -name "state-*" -exec ls -l {} + > "$out/files.txt" 2>/dev/null || true
find "$dir" -name adsblol-quota.json -exec cp {} "$out/" \; 2>/dev/null || true
echo "frames, alerts and CPU in $out; the sandbox folder $dir (rm -rf it when done)"
