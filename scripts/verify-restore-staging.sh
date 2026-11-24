#!/usr/bin/env bash
# خطوة التحقق من الاسترجاع بـ D1 Time Travel — staging بس (docs/BACKUP.md).
# بتعمل: لحظة (bookmark) ← تغيير معروف ← استرجاع للحظة ← تتأكد إن التغيير اختفى.
# ممنوع على production: اسم القاعدة والبيئة مكتوبين هنا ثابتين.
set -euo pipefail
DB="wahy-staging"
ENV="staging"
KEY="system.backup.restore_check"
W="npx wrangler"

read -r -p "ده هيرجّع قاعدة ${DB} للحظة قبل التشغيل بثواني. اكتب staging للتأكيد: " ok
[ "$ok" = "staging" ] || { echo "اتلغى."; exit 1; }

q() { $W d1 execute "$DB" --env "$ENV" --remote --json --command "$1"; }
marker() {
  q "SELECT value_json AS v FROM settings WHERE key = '${KEY}'" |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s)[0].results;console.log(r.length?r[0].v:"<none>")})'
}

echo "١) القيمة الحالية للعلامة:"
BEFORE="$(marker)"
echo "   $BEFORE"

echo "٢) اللحظة (bookmark) قبل التغيير:"
BOOKMARK="$($W d1 time-travel info "$DB" --env "$ENV" --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).bookmark))')"
echo "   $BOOKMARK"
sleep 2

RUN="restore-check-$(date -u +%Y%m%dT%H%M%SZ)"
AT="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
echo "٣) تغيير معروف: العلامة = ${RUN}"
q "INSERT INTO settings (id, key, value_json, created_at, created_by, updated_at) VALUES ('${RUN}', '${KEY}', '\"${RUN}\"', '${AT}', 'cli:restore-check', '${AT}') ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at; INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at) VALUES ('${RUN}', NULL, 'cli:restore-check', 'settings', '${KEY}', 'update', NULL, '\"${RUN}\"', NULL, '${AT}');" >/dev/null
echo "   بعد التغيير: $(marker)"

echo "٤) استرجاع للحظة ${BOOKMARK}"
$W d1 time-travel restore "$DB" --env "$ENV" --bookmark="$BOOKMARK"

AFTER="$(marker)"
echo "٥) بعد الاسترجاع: $AFTER"
if [ "$AFTER" = "$BEFORE" ]; then
  echo "✅ الاسترجاع شغال: العلامة رجعت لقيمتها قبل التغيير. سجّل النتيجة في docs/BACKUP.md."
else
  echo "❌ الاسترجاع مرجعش القيمة (قبل: $BEFORE · بعد: $AFTER). متكملش — بلّغ."
  exit 1
fi
