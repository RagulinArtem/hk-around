#!/usr/bin/env bash
# Send a test OwnTracks location. Usage: GPS_USER=.. GPS_PASSWORD=.. ./scripts/test-owntracks.sh https://hk62.example.com [lat] [lon]
set -euo pipefail
URL="${1:-http://127.0.0.1:8080}"; LAT="${2:-22.2475}"; LON="${3:-114.1545}"
curl -sS -u "$GPS_USER:$GPS_PASSWORD" -H 'Content-Type: application/json' \
  -d "{\"_type\":\"location\",\"lat\":$LAT,\"lon\":$LON,\"tst\":$(date +%s),\"acc\":10,\"batt\":88,\"tid\":\"ar\"}" \
  -w '\nHTTP %{http_code}\n' "$URL/api/owntracks"
