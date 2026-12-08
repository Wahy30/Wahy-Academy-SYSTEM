#!/usr/bin/env bash
# تمرين استرجاع محلي (٨ ديسمبر ٢٠٢٦): خد نسخة من قاعدة D1 المحلية، رجّعها في قاعدة فاضية،
# واتأكد إن البيانات رجعت والـmigrations متسقة. مفيش أي اتصال بـCloudflare: --local بس.
#
# ليه مش `wrangler d1 execute --file` على الـdump الكامل؟
#   `wrangler d1 export` بيكتب الجدول وصفوفه ورا بعض (صفوف audit_log قبل ما جدول audit_redactions يتعمل)،
#   فالاستيراد المباشر بيرفض بـ«no such table: main.audit_redactions». الاسترجاع هنا بيفتح ملف SQLite
#   جديد بـpython3، بيقفل الـFK وقت التحميل، وبعدين بيتأكد بالـ`PRAGMA foreign_key_check` —
#   نفس ترتيب scripts/drive-backup-restore.mjs (جداول ← صفوف ← فهارس وtriggers) من غير إعادة كتابة الـdump.
set -euo pipefail
cd "$(dirname "$0")/.."
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
DUMP="$TMP/dump.sql"; RESTORED="$TMP/restored.sqlite"
SRC="$(find .wrangler/state/v3/d1 -name '*.sqlite' ! -name 'metadata.sqlite' 2>/dev/null | head -1)"
[ -n "$SRC" ] || { echo "❌ مفيش قاعدة محلية. شغّل: npx wrangler d1 migrations apply DB --local"; exit 1; }

echo "١) تصدير القاعدة المحلية ($SRC)"
npx wrangler d1 export DB --local --output "$DUMP" >/dev/null 2>&1
echo "   $(wc -c <"$DUMP") بايت · $(grep -c 'INSERT INTO' "$DUMP") سطر بيانات"

echo "٢) استرجاع الـdump في قاعدة فاضية"
python3 - "$DUMP" "$RESTORED" <<'PY'
import sqlite3,sys
con=sqlite3.connect(sys.argv[2])
con.execute("PRAGMA foreign_keys=OFF")
con.executescript(open(sys.argv[1],encoding='utf-8').read())
con.commit()
bad=con.execute("PRAGMA foreign_key_check").fetchall()
if bad: sys.exit("❌ foreign_key_check: %r" % bad[:5])
if con.execute("PRAGMA integrity_check").fetchone()[0]!="ok": sys.exit("❌ integrity_check فشل")
print("   foreign_key_check نضيف · integrity_check ok")
PY

echo "٣) المقارنة مع الأصل: كائنات القاعدة، صفوف كل جدول، وقايمة الـmigrations"
python3 - "$SRC" "$RESTORED" <<'PY'
import sqlite3,sys
a=sqlite3.connect(sys.argv[1]); b=sqlite3.connect(sys.argv[2])
def objs(c): return {t:c.execute("SELECT count(*) FROM sqlite_master WHERE type=?",(t,)).fetchone()[0] for t in ('table','trigger','view','index')}
oa,ob=objs(a),objs(b)
print("   الأصل:     جداول %(table)d · triggers %(trigger)d · views %(view)d · فهارس %(index)d" % oa)
print("   المسترجع:  جداول %(table)d · triggers %(trigger)d · views %(view)d · فهارس %(index)d" % ob)
if oa!=ob: sys.exit("❌ شكل القاعدة مختلف")
tables=[r[0] for r in a.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall()]
diff=[]
for t in tables:
    ca=a.execute('SELECT count(*) FROM "%s"'%t).fetchone()[0]; cb=b.execute('SELECT count(*) FROM "%s"'%t).fetchone()[0]
    if ca!=cb: diff.append((t,ca,cb))
if diff: sys.exit("❌ صفوف مختلفة: %r" % diff[:10])
ma=[r[0] for r in a.execute("SELECT name FROM d1_migrations ORDER BY id").fetchall()]
mb=[r[0] for r in b.execute("SELECT name FROM d1_migrations ORDER BY id").fetchall()]
print("   صفوف كل الجداول (%d جدول) متطابقة · migrations %d/%d" % (len(tables),len(ma),len(mb)))
if ma!=mb: sys.exit("❌ قايمة الـmigrations مختلفة")
print("✅ الاسترجاع نجح: نفس البيانات ونفس الشكل ونفس الـmigrations.")
PY
