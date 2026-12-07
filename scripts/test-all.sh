#!/bin/bash
# يشغّل السويت الكاملة محليًا شارد ورا شارد، كل شارد تشغيل vitest مستقل (تحت حد الـ118 ثانية)،
# ويطبع في الآخر نفس ملخص الـCI: كام ملف، كام فشل، واسم كل فاشل.
set -u
WORKER_SHARDS=${WORKER_SHARDS:-16}
WEB_SHARDS=${WEB_SHARDS:-4}
OUT=${OUT:-/tmp/wahy-test-all}
mkdir -p "$OUT"
rc_total=0
printf '%-12s %6s %8s %s\n' shard files wall status
for i in $(seq 1 "$WORKER_SHARDS"); do
  files=$(node scripts/ci/shard.mjs --suite worker --shard "$i" --total "$WORKER_SHARDS" 2>/dev/null)
  n=$(echo "$files" | grep -c . )
  s=$(date +%s)
  npx vitest run --config vitest.config.ts --reporter=json --outputFile="$OUT/worker-$i.json" $files >/dev/null 2>&1
  rc=$?
  e=$(date +%s)
  [ $rc -ne 0 ] && rc_total=1
  printf '%-12s %6s %8s %s\n' "worker $i" "$n" "$((e-s))s" "$([ $rc -eq 0 ] && echo ok || echo FAIL)"
done
for i in $(seq 1 "$WEB_SHARDS"); do
  files=$(node scripts/ci/shard.mjs --suite web --shard "$i" --total "$WEB_SHARDS" 2>/dev/null)
  n=$(echo "$files" | grep -c . )
  s=$(date +%s)
  npx vitest run --config vitest.web.config.ts --reporter=json --outputFile="$OUT/web-$i.json" $files >/dev/null 2>&1
  rc=$?
  e=$(date +%s)
  [ $rc -ne 0 ] && rc_total=1
  printf '%-12s %6s %8s %s\n' "web $i" "$n" "$((e-s))s" "$([ $rc -eq 0 ] && echo ok || echo FAIL)"
done
node scripts/ci/report.mjs "$OUT" "{\"worker\":$WORKER_SHARDS,\"web\":$WEB_SHARDS}"
exit $rc_total
