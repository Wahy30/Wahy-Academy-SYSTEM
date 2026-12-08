# سيستم وحي — خريطة البناء (Project Context)

> الملف ده هو المرجع الأساسي لأي جلسة كود على المشروع. اقرأه قبل أي مهمة.
> **ترتيب التنفيذ ومعايير التمام موجودين في `TASKS.md` بس** — الملف ده مبيكررهمش.
> النسخة ٢ (نوفمبر ٢٠٢٦): بعد مراجعة معمارية — التعديلات الأساسية: outbox للأحداث، فصل الاشتراك عن الطفل، مستحقات وتخصيص دفعات، حصص فعلية، مواعيد متكررة بمنطقة زمنية، مفاتيح ثابتة للمراحل، دمج الوحدات لـ ١٣، الأمان في الأساس.
> النسخة ٢.١: إضافة النواقص من المواصفات الأصلية — تقرير التقدم الشهري، موافقات آراء الأهالي، الإرسال لشريحة، اقتراح طلب الترشيح، إنذار «غيّر مواعيده كتير»، تنبيه حد ساعات المدرس، تقرير أسباب التوقف، رقم الاستقبال في سجل الرسايل، اقتراح الأولوية بالـ AI، مهام النظام، وتصنيف الصعوبة للوحدات.
> النسخة ٢.٢ (نوفمبر ٢٠٢٦): قاعدة ثابتة من المالك — ممنوع أي خدمة مدفوعة أو محتاجة كارت (ومنها R2) لحد قرار المالك؛ النسخ الاحتياطي الأساسي D1 Time Travel، والـ export لـ Google Drive بعدين.
> النسخة ٢.٣ (٢٩ نوفمبر ٢٠٢٦): قاعدة ثابتة من أحمد — **أي ربط محتاج بيانات دخول يتعمل من شاشة الإعدادات في الواجهة، مش من السيرفر** (زي ميتا وجوجل درايف). التفاصيل في §١١ «الأسرار والتكاملات».

---

## ١ · المشروع في سطر

نظام إدارة متكامل لأكاديمية وحي (قرآن وتجويد ودراسات إسلامية أونلاين، المدرسين في مصر والعملاء في أمريكا): لوحة واحدة فيها كل أرقام الأكاديمية لحظة بلحظة، من أول رسالة من الإعلان لحد الاشتراك والتجديد، وبالأرقام مش بالإحساس.

**الهدف في جملة واحدة:** لما ترجع الإعلانات في أبريل ٢٠٢٧، كل دولار يتصرف نكون عارفين جاب كام محادثة، وكام عميل مؤهل، وكام تجربة، وكام أسرة دفعت فعلًا، وكام شهر كملت.

**القاعدة الذهبية:** التحويل النهائي هو الدفع، مش الاشتراك ولا المحادثة. «مشترك» يعني وافق على باقة. «مدفوع» يعني أول دفعة وصلت فعلًا. التقارير مبتعّدش المشترك كتحويل نهائي.

---

## ٢ · استراتيجية البناء (تقسيمة الشغل)

Claude Code هو **المشرف والمُركِّب (integrator)**، مش اللي بيكتب كل حاجة من الصفر — عشان نحافظ على الليميت اليومي.

| الجزء | مين يكتبه | ليه |
|---|---|---|
| **العقود** `src/contracts/*` + الـ outbox dispatcher + RBAC middleware | **Claude Code** | صغيرة جدًا وكل حاجة بتتبني عليها — غلطة فيها تتكرر في كل الوحدات |
| الوحدات السهلة والمتوسطة (CRUD، شاشات، تقارير، Cron) | جاهزة برّا (أدوات مجانية) | Claude Code يركّبها ويراجعها |
| التكاملات الحية (respond.io، CAPI، الجماهير) | **Claude Code** | فيها منطق صعب وربط خارجي |

**قواعد استلام أي وحدة جاهزة (عشان المراجعة متاكلش الليميت):**
1. لازم تطابق `src/contracts/` حرفيًا — `npm run typecheck` يعدي.
2. لازم تيجي معاها اختبارات معيار التمام المكتوب في `TASKS.md` — `npm test` يعدي.
3. Claude Code بيراجع: مطابقة العقد، الصلاحيات على كل route، الكتابة في جداول الوحدة بس، مفيش fetch برّا `src/integrations/`. **مش بيقرا الكود سطر سطر ومش بيعيد كتابة وحدة شغالة** — بيصلّح بس.
4. لو الوحدة مخالفة للعقد في حاجة كبيرة: ترجع لأحمد بقائمة المخالفات، مش Claude يعيد كتابتها.

---

## ٣ · حدود السيستم

- السيستم **مش بديل للواتساب ولا respond.io**: respond.io هو محرك المحادثات (inbox، توزيع، قوالب، وكيل AI، بيانات الإعلان). السيستم هو **مصدر الحقيقة** لكل بيانات الأكاديمية والأرقام، وميتا بتستلم منه مين دفع فعلًا.
- السيستم **بيسجل الدفع ومش بيحصّل**: التحصيل من وسيلة الدفع الحالية. **ممنوع تخزين أي بيانات كارت أو حساب بنكي** — رقم العملية بس.
- أي حاجة بتتغير مع الوقت (أسماء المراحل المعروضة، الأسباب، الخصومات، مواعيد الشغل، المهل، العملات، سعر الصرف) تتظبط من الإعدادات مش من الكود. **الأسعار بيتها جدول `price_list` بس** (مش settings).

---

## ٤ · المعمارية

Modular monolith — تطبيق واحد منظم بوحدات مستقلة، مش microservices.

```
[أولياء الأمور] ← واتساب / إنستجرام / ماسنجر → [respond.io] ←API/Webhooks→ [سيستم وحي] ←CAPI/Insights API→ [ميتا]
                                                          │
        ┌─────────────────────────────────────────────────┴──────┐
        │  React SPA (عربي RTL)  — Cloudflare Pages              │
        │  API (REST, Hono)      — Cloudflare Workers            │
        │  قاعدة البيانات        — Cloudflare D1 (SQLite)        │
        │  مهام مجدولة           — Cron Triggers                 │
        │  مساعد ذكي             — Workers AI                    │
        │  نسخ احتياطي           — D1 Time Travel (مفيش R2)      │
        └────────────────────────────────────────────────────────┘
```

### شكل كل وحدة (Module Contract)

```
src/modules/<name>/
  module.ts     # export const module: ModuleDef
  service.ts    # كل منطق الوحدة — الكاتب الوحيد لجداولها
  queries.ts    # استعلامات قراءة فقط تقدر وحدات تانية تستخدمها
  api.ts        # REST routes -> service (مفيش منطق هنا) + الصلاحية على كل route
  handlers.ts   # الأحداث اللي الوحدة بتسمعها
  ui/           # شاشات React
  *.test.ts     # اختبارات معيار التمام
```

```ts
// src/contracts/module.ts
export interface ModuleDef {
  name: string;
  routes: { method: 'GET'|'POST'|'PATCH'|'DELETE'; path: string; handler: string; permission: Permission }[];
  tables: string[];                                  // الجداول اللي الوحدة دي بس تكتب فيها
  emits: EventName[];
  handles: Partial<Record<EventName, string>>;       // اسم الـ handler في handlers.ts
}
```

**بيانات الأسرة في أي وحدة أو جدول جديد (إجباري — التيستات بتفشل من غيره):**
- أي جدول فيه `family_id` (أو `*_family_id`) يتسجل في `src/worker/privacy.ts`: الوحدة صاحبته، وكل عمود متصنف `personal` (بقيمة المسح وهل عليه trigger) أو `other`. الأعمدة الشخصية بتدخل `PERSONAL_FIELDS` لوحدها.
- الوحدة بتتعامل مع `family.merged` (نقل صفوفها للكارت النهائي بالـ helpers في `families/queries.ts` — ممنوع تمشي ورا `merged_into_id` بنفسها) و`family.anonymized` (مسح الأعمدة الشخصية على الكارت وكل الكروت اللي اتدمجت فيه).
- عمود شخصي محمي = trigger في migration جديدة بيرفض قيمة حقيقية على كارت متخفي، وسطر جديد على كارت مدموج/ممسوح.
- `test/privacy-registry.test.ts` بيولّد تيستات المسح (متسلسل A ← B ← C) والـ triggers من السجل، وبيفشل لو جدول أو عمود مش متصنف أو وحدة مش بتسمع الحدثين.

### الترابط بين الوحدات

- **الكتابة:** ممنوع وحدة تكتب في جدول وحدة تانية أو تنادي `service` بتاعها. التأثير على وحدة تانية = **حدث**.
- **القراءة:** مسموح وحدة تستخدم `queries.ts` بتاعة وحدة تانية (قراءة بس). التقارير والكارت بيجمّعوا من كذا وحدة بالطريقة دي — من غير نسخ بيانات.

### الأحداث: نمط Outbox (إجباري)

D1 مفيهاش transactions تفاعلية (BEGIN/COMMIT) — اللي فيها `db.batch()` وهو atomic. عشان كده:

1. الـ service بيكتب التغيير **وسطر الحدث في جدول `events` (status=pending) في نفس `db.batch()`**. يا الاتنين يتكتبوا يا ولا واحد.
2. بعد الرد على الطلب (`ctx.waitUntil`) الـ dispatcher بيشغّل الـ handlers.
3. Cron كل ٥ دقايق بيلم أي حدث `pending` أو `failed` (أقل من ٥ محاولات) ويعيد تشغيله.
4. **كل handler لازم يكون idempotent:** جدول `event_handlers_done (event_id, handler) UNIQUE` — لو اتنفذ قبل كده يتخطى.
5. **ممنوع أي اتصال خارجي (ميتا، respond.io، AI) جوه طلب المستخدم.** دايمًا handler بعد الطلب، عشان فشل ميتا ميوقعش تسجيل دفعة.
6. بعد ٥ محاولات فاشلة: الحدث `failed` + مهمة تنبيه للإدارة.

### الأحداث (`src/contracts/events.ts`)

```
family.created · family.updated · family.stageChanged · family.qualified · family.lost · family.disqualified
family.prioritySuggested                                     (مرحلة ٢)
trial.booked · trial.rescheduled · trial.attended · trial.noShow · trial.reportReady · trial.cancelled · trial.groupJoined · trial.offerSent
subscription.created · subscription.changed · subscription.paused · subscription.resumed · subscription.stopped
lesson.held · lesson.absent · lesson.cancelled · lesson.rescheduled · lesson.generationConflict   (مهمة ٧ — حصة اتخطت بتضارب/اتحل/اتلغى)
teacher.suspended                                             (مهمة ٧ — تعليق طوارئ لملف مدرس)
progressReport.submitted · progressReport.sent · progressReport.delivery   (مرحلة ٢ — delivery: نتيجة قناة الإرسال، المحادثات بتطلعه والاشتراكات بتكتب)
consent.testimonialGiven · consent.testimonialWithdrawn         (مرحلة ٢)
teacher.nearCapacity
invoice.issued · invoice.overdue · payment.recorded · payment.refunded
task.created · task.escalated
whatsapp.messageReceived · whatsapp.windowExpiring          (مرحلة ٢)
```

مثال كامل: تسجيل دفعة ← `payment.recorded` ← المراحل تنقل الكارت «مدفوع» لو دي أول دفعة + المهام تلغي المتابعة وتجدول التجديد + التقارير تحدث `daily_stats` + ميتا تبعت `paid` بقيمته (مرحلة ٣). **وحدة المدفوعات متعرفش عن أي حد فيهم حاجة.**

### قواعد التوسع

1. القوائم والقيم المتغيرة من settings — بمفاتيح ثابتة في الكود وأسماء معروضة قابلة للتعديل.
2. كل تغيير حالة يتسجل بتاريخه (`stage_history`, `audit_log`, `events`). التقارير بتتحسب من التواريخ مش من الحالة الحالية.
3. API واحد من أول يوم — الواجهة وrespond.io وأي أداة جاية بيستخدموه (الأدوات بـ service token مش جلسة مستخدم).
4. فيتشر جديد = وحدة جديدة بنفس العقد.
5. كل كلام خارجي في `src/integrations/` بس.

### أدوار السجلات (عشان محدش يكتب نفس الحاجة مرتين)

| الجدول | بيسجل إيه | مين بيكتب |
|---|---|---|
| `events` | outbox — حدث حصل في البيزنس وحمولته | الـ service صاحب التغيير |
| `audit_log` | مين عدّل إيه (قبل/بعد) | الـ middleware تلقائيًا على كل كتابة |
| `stage_history` | انتقالات المراحل بس — مصدر تقارير الفانل | وحدة المراحل |
| `message_log` | الرسايل نفسها | وحدة المحادثات |

---

## ٥ · الستاك والحدود المجانية

| المكوّن | الأداة | الحد المجاني | ملاحظة |
|---|---|---|---|
| الواجهة | Cloudflare Pages + React + Vite | مجاني | عربي RTL، خط Cairo/Tajawal |
| الـ API | Cloudflare Workers + Hono | 100,000 طلب/يوم · **~10ms CPU لكل طلب** | نفس حساب الداشبورد الشغال |
| قاعدة البيانات | Cloudflare D1 | 5GB · 5M صف مقروء · 100K صف مكتوب/يوم | migrations بـ `wrangler d1 migrations` |
| المهام المجدولة | Cron Triggers (توقيت UTC) | عدد محدود | **اتنين بس:** كل ٥ دقايق + يومي |
| المساعد الذكي | Workers AI | 10,000 neurons/يوم | حد يومي ثابت في الكود |
| نسخ احتياطي | D1 Time Travel (+ export لـ Google Drive بتاع المالك بعدين) | مجاني | **مفيش R2** — محتاج كارت (قاعدة v2.2) |
| محرك المحادثات (من يناير) | respond.io | **مدفوع — قرار المالك** | المكون المدفوع الوحيد |

### قواعد إجبارية عشان نفضل جوه المجاني

- **قاعدة ثابتة (v2.2): ممنوع أي خدمة مدفوعة أو محتاجة كارت دفع، ومنها R2، لحد ما المالك يقرر.** مفيش حاجة في السيستم تعتمد على R2. أي ملف (زي `content_ref`) يتخزن نص أو لينك لحد القرار.
- **CPU:** أي شغل تقيل (استيراد CSV، تصنيف المحادثات القديمة، توليد حصص الشهر، export) بيتقسم دفعات صغيرة (٥٠–١٠٠ صف) في جدول `jobs` والـ Cron بيكمّل دفعة كل مرة. ممنوع loop على آلاف الصفوف في طلب واحد.
- **الصفوف المقروءة:** indexes على كل FK وكل عمود تاريخ بيتعمل عليه فلتر. لوحة الأرقام بتقرا من `daily_stats` (بيتحسب بالـ Cron اليومي ومن الأحداث) مش بتلف على `events` كله.
- **الـ Cron:** `*/5 * * * *` (outbox + jobs + تذكيرات قريبة) و `0 3 * * *` = ٥ الفجر بتوقيت القاهرة شتاءً (مهام اليوم، توليد الحصص، `daily_stats`، النسخ الاحتياطي). الـ Cron بـ UTC — أي حساب "اليوم" يتعمل بتوقيت `Africa/Cairo` صراحة.
- **Workers AI:** عداد neurons يومي في `settings`؛ لما يقرب من الحد يقف ويكمل بكرة.

---

## ٦ · نموذج البيانات (D1 / SQLite)

**قاعدة ثابتة (أحمد، ١ ديسمبر ٢٠٢٦): أي جدول جديد لازم يشيل `created_at` و`created_by` و`updated_at` و`updated_by` (جداول append-only محتاجة `created_*` بس). بتتعيّن في الـ service من `ctx.tx.actor` مش من العميل، والقديم بيتعبّى `legacy`. الاختبار `test/schema-audit-fields.test.ts` بيفشل لو جدول جديد ناقص (راجع `docs/WAHY-MASTER-PLAN.md`، بند م50).**

**قواعد عامة لكل جدول:** `id` (TEXT, ulid) · `created_at` · `created_by` · `updated_at` · `deleted_at` (الحذف بعلامة). الفلوس بتتخزن **integer بالسنت/القرش** مع عمود `currency` — ممنوع float. كل FK عليه index.

**Snapshot ≠ تكرار:** السعر المتفق عليه في الاشتراك، وقيمة الفاتورة، ومبلغ الدفعة **بيتنسخوا وقت المعاملة** عن قصد — دي معاملة حصلت بالرقم ده، ومينفعش تتغير لما قائمة الأسعار تتغير. ده الاستثناء الوحيد لقاعدة "متنسخش".

### الأسر والعملاء

- **families** — parent_name, email, country, state_city, **timezone (IANA مثل America/New_York)**, **timezone_source (auto/manual)**, language, source_key (إجباري), stage_key (cache), stage_cached_at, priority (hot/warm/cold), **priority_suggested, priority_suggested_reason, priority_suggested_at (مرحلة ٢ — اقتراح AI، الموظف بيأكده أو يتجاهله؛ ممنوع يغير `priority` لوحده)**, next_step, next_step_at (إجباري), assignee_id (إجباري), lost_reason_key, disqualify_reason_key, out_of_market (bool), **contact_opt_out (bool) — «ماتتواصلوش معايا»**, notes
- **family_contacts** — family_id, **phone_e164 UNIQUE**, relation (father/mother/guardian/other), is_primary, has_whatsapp
  - البحث والمنع من التكرار بالرقم هنا. الأسرة ممكن يكون ليها أكتر من رقم. تغيير الرقم = سطر جديد مش تعديل الأسرة.
  - شاشة «دمج كارتين» للإدارة (بتنقل الأطفال والسجلات وتسجل في audit).
- **children** — family_id, name, birth_year (أو age_at + age_recorded_at عشان السن ميتجمدش), level_key, goal_key, teacher_gender_pref, notes
- **stage_history** — family_id, from_stage_key, to_stage_key, **reason_key (إجباري مع lost/disqualified بس)**, at, by_user_id, **actor (ActorRef — مين عمل الحركة لو مش موظف)**, note, **prev_id (السطر اللي قبله في سلسلة الكارت — UNIQUE مع family_id = optimistic check في الـ DB)**, **merged_from_family_id (سطور اتنقلت من كارت اتدمج — للتقارير، ومبتدخلش في المرحلة الحالية)**
  - append-only (trigger): مفيش مسح ولا تعديل غير نقل الدمج ومسح `note` في إخفاء الهوية.
- **qualification_answers** — family_id, question_key, answer, answered_at (أسئلة التأهيل من settings)
- **family_objections** — family_id, objection_key, note, at
- **ads_attribution** — family_id, ctwa_clid, campaign_id/name, adset_id/name, ad_id/name, platform, placement, ad_account (usd/egp), clicked_at, **touch (first/subsequent)**
  - القاعدة: **التقارير بتنسب الأسرة لأول لمسة (first touch)**. اللمسات اللي بعدها بتتخزن للتحليل بس. (اتأكد في §١٤ سؤال ١٢)
- **preapproved_map** — message_text, campaign_id, ad_id, active (الإسناد اليدوي قبل الربط التلقائي)
- **referrals** — referrer_family_id, referred_family_id UNIQUE, reward_status (open/approved/paid), reward_value, reward_currency, approved_by
- **referral_asks** (مرحلة ٢) — family_id, trigger (good_progress/surah_completed/manual), trigger_ref_id (تقرير التقدم), asked_at, asked_by, outcome (pending/referred/declined)
  - بيمنع إننا نطلب ترشيح من نفس الأسرة أكتر من مرة كل N يوم (من settings).
- **testimonial_consents** (مرحلة ٢) — family_id, scope (ads/website/social), **consent_given_at (إجباري)**, recorded_by, method (whatsapp/call/form), evidence_ref (لينك الرسالة أو ملاحظة), content_ref (الرأي نفسه — نص أو ملف R2), withdrawn_at
  - رأي أسرة **ممنوع يتعلم «متاح للإعلانات» من غير سطر موافقة ساري** (`withdrawn_at IS NULL`) للنطاق ده. السحب بيوقف الاستخدام من تاريخه.
  - ممنوع أي صورة أو صوت لطفل في `content_ref` من غير موافقة ولي الأمر صريحة على ده بالذات (مكتوبة في `scope`).

### المدرسين

- **teachers** — **user_id (FK users، nullable لحد ما يتعمله حساب)**, name, gender, subjects (json), languages, max_weekly_minutes, active
- **teacher_availability** — teacher_id, weekday (0–6), **start_local 'HH:MM', end_local 'HH:MM', tz (IANA، الافتراضي Africa/Cairo)**
  - منطقة واحدة لكل مدرس (اسمها القانوني). فترة عابرة لنص الليل = سطرين، والعرض بيدمج المتداخل واللازق في UTC.
- **teacher_suspensions** (مهمة ٧ — تعليق الطوارئ على مستوى الحساب، append-only) — teacher_id, user_id, suspended_at, lifted_at
  - سطر لكل (تعليق، حساب) في نفس batch قفل الملف. core بتقراه: أي جلسة للحساب اتعملت قبل أي تعليق ليه ميتة للأبد، والدخول ممنوع بأي دور طول ما فيه تعليق متشالش. نقل الملف لحساب تاني مبيكتبش فوقه. الرفع = تفعيل الملف وهو مربوط بنفس الحساب.
  - **القفل العادي ≠ التعليق** (لازم يتوضح في شاشة الإدارة): القفل العادي (`active=false`، من غير حجوزات) بيمنع الدخول طول ما هو مقفول بس، والجلسة بترجع بعد التفعيل.
- **teacher_rates** — teacher_id, rate_per_hour, currency, effective_from (الإدارة بس) — قيمته TODO لحد إجابة §١٤ سؤال ١٠
- **تنبيه حد الساعات:** لما مجموع دقايق الجداول الأسبوعية النشطة للمدرس يوصل نسبة من `max_weekly_minutes` (من settings، الافتراضي ٩٠٪) بيطلع `teacher.nearCapacity` ← مهمة للتنسيق، وشاشة الحجز بتعرض تحذير. الوصول للحد نفسه بيمنع الحجز (والإدارة بس تقدر تتخطاه بسبب مسجل في audit).

### التجارب

- **trials** — child_id, family_id, teacher_id, **starts_at (UTC)**, duration_min, status (booked/attended/no_show/rescheduled/cancelled), rescheduled_from_id, group_link_sent_at, group_joined_at, report_level, report_plan, report_lessons_per_week, offer_sent_at, report_submitted_at
  - المدرس مشغول؟ واجهة واحدة `src/worker/teacher-busy.ts` (التجارب + الحصص من مهمة ٧) — أي حجز بيسأل هناك بلحظات UTC `[start, end)` + `tx.assert`.

### الاشتراكات والحصص

- **packages** — key, lesson_minutes (30/45/60), lessons_per_week, active
  - قرار المالك (نوفمبر ٢٠٢٦): ١٢ بتتباع (× ٢–٥ في الأسبوع)؛ باقات الحصة الواحدة `active=0` ومفاتيحها محجوزة. مدة/عدد حصص باقة موجودة **ممنوع يتغير** (trigger) ولا تتمسح — باقة جديدة بدلها.
- **price_list** — package_id, currency, amount, effective_from — **البيت الوحيد للأسعار**
  - **ترتيب الإنشاء:** جدولا `packages` و`price_list` بيتعملوا في migration الخطوة ٧ (subscriptions) مع **seed** للباقات والأسعار المؤكدة (أو أسعار staging مؤقتة لحد إجابة §١٤ س٥)، عشان الاستيراد (الخطوة ٨) يلاقي الـ FK. شاشة تعديل الأسعار وقواعد الكتابة بتاعتها بتيجي مع billing (الخطوة ٩)، ولحد وقتها التعديل بالـ seed بس.
- **subscriptions** (بدل students) — child_id, teacher_id, package_id, **price_list_id (nullable — فاضي للاشتراكات المستوردة اللي سعرها القديم مش في القائمة)**, **agreed_amount + currency (snapshot بعد الخصم — إجباري دايمًا)**, source (manual/import), status (active/paused/stopped), start_date, end_date (exclusive), **family_id (مرجع الأسرة — للدمج/الإخفاء/الفوترة)**, paused_at, pause_return_date, stop_reason_key (إجباري عند الإيقاف — ١١ مفتاح + `changed` و`erased` للنظام؛ `erased` = اتقفل بإخفاء هوية الكارت، بند لوحده في التقرير مش churn), **stop_note / pause_note (اختياري ٥٠٠ حرف — شخصي)**, replaces_subscription_id, **schedule_tz (منطقة الجدول)**, **lessons_generated_until (cache التوليد)**
  - تغيير الباقة أو المدرس = سطر جديد بيقفل القديم (`end_date`) ويشاور عليه. كده "الساعات المضافة/الواقفة" بتتحسب صح من التاريخ.
  - «الطالب» في الواجهة = طفل عنده اشتراك نشط. مفيش جدول students.
- **schedules** — subscription_id, weekday, **start_local 'HH:MM', tz (IANA)** — المدة من الباقة
  - منع التضارب: لنفس المدرس، أي حصتين بيتقاطعوا في `[start, start+duration)` **بعد تحويلهم لنفس التوقيت لكل تاريخ** — مش مقارنة يوم ووقت بس.
- **lessons** (الحصص الفعلية) — subscription_id, teacher_id (**اللي أدّاها فعلًا — ممكن بديل**), starts_at (UTC), duration_min, status (scheduled/held/student_absent/teacher_absent/cancelled/rescheduled), **changed_by_party (family/teacher/academy)** — إجباري لو cancelled أو rescheduled, rescheduled_to_id, makeup_of_id, note, **family_id**, **schedule_id + local_date (للمتولدة — UNIQUE عشان التوليد ميكررش)**
- **lesson_conflicts** (مهمة ٧ — مراجعة PR #8) — subscription_id, family_id, schedule_id, local_date (UNIQUE مع schedule_id), teacher_id, starts_at, duration_min, reason_key (teacher_busy/child_busy/both_busy/teacher_unavailable), status (open/resolved/cancelled), opened_at, resolution_key (makeup/regenerated/dismissed/subscription_closed/family_anonymized), resolved_lesson_id, resolved_at, resolved_by, note (شخصي)
  - حصة متولدة (بالـ Cron أو الرجوع من الإيقاف) المدرس أو الطفل مشغول وقتها أو برّا الإتاحة **مبتضيعش**: بتتسجل هنا + مهمة `lesson_conflict` للتنسيق. الحل (حصة + الحالة) atomic. الاشتراك وقف/اتغير أو الكارت اتخفى ← المفتوح بيتلغي. الإنشاء والتغيير بتضارب معروف ← 409 مش تضارب متسجل.
  - بتتولد من `schedules` بالـ Cron لأسبوعين قدام. الحضور = status على الحصة (مفيش جدول attendance منفصل).
  - أجور المدرس = الحصص `held` × سعره. ساعات الطالب الفعلية من هنا.
  - «غيّر مواعيده كتير» = عدد الحصص `rescheduled/cancelled` بـ `changed_by_party=family` في آخر ٣٠ يوم ≥ حد من settings (الافتراضي ٣). تغيير المدرس أو الأكاديمية **مبيتحسبش** على الأسرة.
- **progress_reports** (مرحلة ٢ — تقرير التقدم الشهري) — subscription_id, child_id, teacher_id, month, memorized_from, memorized_to (سورة/آية أو جزء), level_key, rating (1–5), **surah_completed (bool)**, teacher_notes, submitted_at, reviewed_by, sent_to_parent_at, sent_by
  - UNIQUE(subscription_id, month). المدرس بيكتب، المتابعة بتراجع وتبعت. الرسالة لولي الأمر بتتسجل في `message_log`.
  - تقرير `rating` ≥ حد من settings أو `surah_completed` ← اقتراح «اطلب ترشيح» كمهمة (لو مفيش طلب ترشيح لنفس الأسرة في الفترة المسموحة).

### الفلوس — الدفع على مستوى الأسرة

- **discounts** — family_id, subscription_id?, type (siblings/other), mode (percent/fixed), value, valid_from, valid_to, reason, approved_by (إجباري لـ other)
  - خصم الأخوات قاعدة تلقائية بتتطبق وقت إصدار الفاتورة لما يكون فيه أكتر من اشتراك نشط في الأسرة.
- **invoices** (المستحق) — family_id, period_start, period_end, due_date, currency, subtotal, discount_total, total, status (open/partial/paid/void)
- **invoice_lines** — invoice_id, subscription_id, description, amount, discount_amount
- **payments** — family_id, kind (payment/refund), amount, currency, paid_at, method_key, **txn_ref (UNIQUE لو موجود)**, note
- **payment_allocations** — payment_id, invoice_id, amount
  - «متأخر» = فاتورة `open/partial` عدّى `due_date` بتاعها + مهلة من settings. ده اللي بيطلّع `invoice.overdue`.
  - دفعة مقدمة لكذا شهر = دفعة واحدة متخصصة على كذا فاتورة. دفعة جزئية = فاتورة `partial`.
  - "مدفوع" (المرحلة) = أول `payment.recorded` للأسرة.
- **expenses** — month, category_key, amount, currency, note
- **exchange_rates** — month, currency, rate_to_usd (دلوقتي EGP بس؛ جاهز لعملات تانية)

### الشغل اليومي

- **tasks** — **scope (family/teacher/system)**, family_id?, subscription_id?, teacher_id?, type_key, title, due_at, assignee_id (إجباري), status (open/done/cancelled), template_id, dedupe_key UNIQUE
  - `family_id` nullable، بس الـ service بيفرض: `scope=family` ← family_id إجباري؛ `scope=teacher` ← teacher_id إجباري؛ `scope=system` ← مهام زي «افتح واتساب بيزنس (كل ١٤ يوم)»، «حدث فاشل»، «Cron مشتغلش». (CHECK في الـ migration + اختبار.)
  - `dedupe_key` (مثلًا `followup_d3:<family_id>` أو `wa_business_open:<date>`) عشان الـ Cron ميطلعش نفس المهمة مرتين.
  - أنواع المهام: next_step, followup, escalation, rebook_trial, renewal, early_warning_absence, early_warning_overdue, **early_warning_reschedules**, satisfaction_call, referral_reward, **referral_ask**, group_link_timeout, **progress_report_fill (للمدرس)**, **progress_report_send (للمتابعة)**, **teacher_near_capacity**, system_alert, **trial_reminder**, **trial_offer** (مهمة ٦), **lesson_conflict**, **teacher_reassign** (مهمة ٧).
- **message_templates** — step_key, **category (marketing/utility/service)**, body (placeholders), language
- **message_log** — family_id, channel, direction (in/out), body, sent_via, **business_number (الرقم بتاعنا اللي المحادثة جت عليه أو اتبعتت منه — E.164)**, broadcast_id?, at, by_user_id, external_id
- **segments** (مرحلة ٢) — name, filter_key, params_json, created_by
  - **الفلاتر من قائمة ثابتة في الكود** (مثلًا `trial_attended_not_subscribed {days}`، `paused_since {days}`، `stage_is {stage_key}`) — **ممنوع SQL حر من الواجهة.** فلتر جديد = كود جديد يتراجع.
- **broadcasts** (مرحلة ٢) — segment_id, template_id, status (draft/approved/sending/done/cancelled), approved_by, recipients_count, sent_count, skipped_count, started_at, finished_at
- **broadcast_recipients** (مرحلة ٢) — broadcast_id, family_id, status (queued/sent/skipped/failed), skip_reason (opt_out/window_closed/us_marketing_block/no_whatsapp), UNIQUE(broadcast_id, family_id)
  - قبل الإرسال: معاينة بالعدد وأسباب الاستبعاد ← موافقة (إدارة أو مالك) ← الإرسال بدفعات عبر `jobs`. كل مستلم بيعدي على نفس حارس الإرسال الفردي (opt-out، الشباك، منع التسويقي لـ +1).
- **whatsapp_windows** — family_id, last_client_msg_at, window_24h_until, window_72h_until — **cache مشتق من message_log** (يتحسب تاني في أي وقت). بيبدأ يتملي من المرحلة ٢.
- **old_chats** (staging للـ ١,٧٨٦ محادثة) — phone_e164, name?, raw_text, ai_category, priority, assigned_to, status, **family_id (بعد ما تتحول لكارت)** — بعد المعالجة الكارت هو المصدر، والجدول ده أرشيف.

### النظام والتكاملات

- **users** — name, username UNIQUE, password_hash, role (owner/admin/marketing/sales/coordinator/teacher), **totp_secret_enc (إجباري للمالك والإدارة)**, active, last_login_at
- **user_sessions** — user_id, token_hash, expires_at, ip, user_agent
- **api_tokens** — name, token_hash, scopes, active (لـ respond.io وأي أداة — مش جلسة مستخدم)
- **audit_log** — user_id, entity, entity_id, action, before_json, after_json, at — **append-only: مفيش route بيعدل أو يمسح منه**
- **events** — id, name, payload_json, emitted_by, at, status (pending/done/failed), attempts, last_error
- **event_handlers_done** — event_id, handler, at — UNIQUE(event_id, handler)
- **jobs** — type, cursor, status, progress, error (للشغل التقيل المقسم دفعات)
- **daily_stats** — date, metric_key, dimension_json, value (للوحة الأرقام)
- **meta_events** — family_id, event_name, value, currency, idempotency_key UNIQUE, sent_at, result
- **ad_spend_daily** — date, account (usd/egp), campaign_id, adset_id, ad_id, spend, spend_charged (شامل VAT ومصاريف البنك للمصري), currency, impressions, conversations, leads
- **settings** — key, value_json (المراحل وأسماؤها المعروضة، الأسباب، الاعتراضات، المصادر، أسئلة التأهيل، مواعيد الشغل، المهل، العملات، المكافآت) — **مفيش أسعار هنا**
- **imports** — type, filename, rows_count, rows_ok, rows_failed, status, at

### العلاقات (ER)

| العلاقة | النوع | ملاحظات |
|---|---|---|
| families ← family_contacts | 1 : N | الرقم UNIQUE هنا |
| families ← children | 1 : N | |
| families ← stage_history / qualification_answers / family_objections | 1 : N | |
| families ← ads_attribution | 1 : N | التقارير بأول لمسة |
| families ← referrals | 1 : N (self) | |
| families ← whatsapp_windows | 1 : 1 | cache |
| families ← invoices / payments / discounts / message_log / meta_events | 1 : N | الدفع على مستوى الأسرة |
| families ← tasks | 1 : N (اختياري) | مهام النظام والمدرس من غير أسرة |
| families ← referral_asks / testimonial_consents | 1 : N | مرحلة ٢ |
| subscriptions ← progress_reports | 1 : N | تقرير لكل شهر |
| segments ← broadcasts ← broadcast_recipients → families | | مرحلة ٢ |
| payments ↔ invoices | N : N عبر payment_allocations | |
| invoices ← invoice_lines → subscriptions | | سطر لكل اشتراك |
| children ← trials → teachers | 1 : N / N : 1 | |
| children ← subscriptions → teachers, packages, price_list | | التجربة والاشتراك على مستوى الطفل |
| subscriptions ← schedules / lessons | 1 : N | lessons.teacher_id = اللي أدّاها فعلًا |
| packages ← price_list | 1 : N | بتاريخ بداية |
| teachers ← teacher_availability / teacher_rates | 1 : N | |
| users ← teachers | 1 : 1 | |
| users ← أي كيان | بالـ id | created_by / assignee_id / approved_by |
| ad_spend_daily ↔ ads_attribution | بـ ad_id من غير FK | |

**أمثلة تطبيقية على مصدر الحقيقة:**
- رقم ولي الأمر في `family_contacts` بس. اسم المدرس في `teachers` بس. السعر الحالي في `price_list` بس.
- المرحلة الحالية = آخر سطر في `stage_history`؛ `families.stage_key` cache مكتوب جنبه وقت آخر حساب.
- الأسماء المعروضة: JOIN بالـ id وقت العرض، مش نص متخزن.

---

## ٧ · المراحل والتعريفات الثابتة

**المفتاح ثابت في الكود، والاسم المعروض من settings.** ممنوع منطق يعتمد على الاسم العربي.

| المفتاح | الاسم المعروض | ملاحظة |
|---|---|---|
| `new_conversation` | محادثة جديدة | |
| `qualified` | عميل مؤهل | |
| `trial_booked` | تجربة محجوزة | **«مستني لينك الجروب» شارة مشتقة** من `trials.group_joined_at IS NULL` — مش مرحلة منفصلة (اتأكد في §١٤ سؤال ١١) |
| `trial_attended` | تجربة حضرت | |
| `offer_sent` | عرض اتقدم | |
| `subscribed_unpaid` | مشترك (مستني الدفع) | |
| `paid` | مدفوع | أول دفعة وصلت — **التحويل النهائي** |
| `active` | مستمر | بعد التجديد الأول |
| `lost` | خسارة | سبب إجباري: السعر، المواعيد، مش جاد، راح لمنافس، مش بيرد خالص، طلب حاجة مش بنقدمها، أخرى |
| `disqualified` | غير مؤهل | سبب منفصل: خارج السوق، رسالة الإعلان بس ومردش، مش عميل، رسالة مسيئة/سبام |

- مرحلة الأسرة = **الفانل البيعي** (أبعد نقطة وصلتلها الأسرة). حالة كل طفل بتيجي من تجاربه واشتراكاته. لو طفل دفع وأخوه لسه في التجربة، الأسرة «مدفوع».
- Labels واتساب بيزنس (لحد respond.io) والـ Lifecycle في respond.io بيتربطوا بالمفتاح، مش بالاسم.

**تعريف المؤهل:** جوه السوق المستهدف + رد على أسئلة التأهيل الأساسية (سن الطفل، المستوى، الهدف، المنطقة الزمنية، الأوقات المناسبة، الإيميل) + مهتم بخدمة بنقدمها. التعريف مكتوب في الواجهة جنب الزرار.

**قواعد إجبارية في الكود:**
1. مفيش كارت من غير مصدر + خطوة جاية بتاريخها + مسؤول. اللي من غيرهم في قائمة «عملاء ضايعين».
2. مفيش قفل كارت من غير سبب. مفيش حساب مشترك. كل مهمة ليها مسؤول.
3. الدولة والمنطقة الزمنية **قيمة افتراضية** من كود الرقم (`timezone_source=auto`) والموظف يعدلها (`manual`). أمريكا فيها كذا منطقة زمنية: الافتراضي حسب area code لو متاح، وإلا يتطلب من الموظف. أي رقم برّا السوق ياخد `out_of_market`.
4. **المواعيد اللي بتحصل مرة واحدة** (تجربة، حصة متولدة) تتخزن UTC. **المواعيد المتكررة** (إتاحة المدرس، جدول الطالب) تتخزن وقت محلي + منطقة زمنية IANA، وبتتحول لكل تاريخ لوحده. السبب: مصر وأمريكا عندهم توقيت صيفي بيتغير في تواريخ مختلفة — الفرق بينهم مش ثابت طول السنة.
5. العرض دايمًا بتوقيت مصر + توقيت العميل جنب بعض.
6. التجربة والاشتراك على مستوى الطفل، الدفع على مستوى الأسرة.
7. هدف المحادثة: حجز تجربة خلال ٤٨ ساعة.
8. أسرة عليها `contact_opt_out` متطلعش ليها مهام متابعة ولا رسايل.

---

## ٨ · الوحدات (١٣ وحدة بدل ١٨)

اتدمجت الوحدات الصغيرة اللي بتكتب في نفس الكيان، عشان التركيب أسهل والليميت أوفر. الحرف القديم بين قوسين.

**مفتاح الصعوبة:** سهلة = CRUD وقواعد بسيطة · متوسطة = منطق فيه حسابات أو توقيت أو Cron · صعبة = ربط حي بخدمة خارجية أو منطق لو غلط بيبوّظ كل حاجة بعده. **الأجزاء الصعبة بيكتبها Claude Code.**

| # | الوحدة | بتشمل | الجداول اللي بتكتب فيها | الصعوبة | من يبنيها |
|---|---|---|---|---|---|
| core | الأساس (٠ + O + R) | العقود، outbox، auth + 2FA، RBAC، audit، settings، jobs، backup | users, user_sessions, api_tokens, audit_log, events, event_handlers_done, jobs, settings, imports | **صعبة** (العقود + outbox + RBAC) · سهلة (settings، شاشة المستخدمين) | **Claude** للصعب · الباقي جاهز (auth منقول من الداشبورد) |
| families | كارت العميل (A + B + D + L) | الكارت، الأرقام والدمج، المصدر، التأهيل، الاعتراضات، الترشيحات، طلب الترشيح، موافقات الآراء | families, family_contacts, children, qualification_answers, family_objections, ads_attribution, preapproved_map, referrals, referral_asks, testimonial_consents | سهلة · الدمج متوسطة | جاهزة |
| pipeline | المراحل (C) | المراحل، Kanban، الأسباب | stage_history (+ cache على families عبر حدث) | سهلة · مزامنة respond.io صعبة (مرحلة ٢) | جاهزة · المزامنة **Claude** |
| teachers | المدرسين (G) | الملف، الإتاحة، الأجور، تنبيه حد الساعات | teachers, teacher_availability, teacher_rates | **متوسطة** — اختبارات التوقيت إجبارية | جاهزة |
| trials | التجارب (F) | الحجز، الجروب، التذكيرات، الحضور، التقرير، العرض | trials | متوسطة | جاهزة |
| subscriptions | الاشتراكات (H) | الباقات، الاشتراك، الجدول، الحصص والحضور، تقرير التقدم الشهري | packages, subscriptions, schedules, lessons, progress_reports | متوسطة (توليد الحصص والتضارب) · تقرير التقدم سهلة | جاهزة |
| billing | الفلوس (I) | الأسعار، الخصومات، الفواتير، الدفعات، المصاريف، الصرف | price_list, discounts, invoices, invoice_lines, payments, payment_allocations, expenses, exchange_rates | **متوسطة** — اختبارات الفلوس إجبارية · لينكات الدفع صعبة (مرحلة ٤) | جاهزة |
| tasks | المهام (J + K) | محرك المهام بالـ Cron، المتابعة، الإنذار المبكر، الاحتفاظ، مهام النظام | tasks, message_templates | متوسطة | جاهزة |
| reports | الأرقام (N) | الفانل، الأسبوعي، تقرير المالك، أسباب التوقف، اكتمال البيانات | daily_stats | متوسطة · مؤشرات الإعلانات (مرحلة ٣) متوسطة | جاهزة |
| imports | الاستيراد (P) | Excel، المحادثات القديمة وتصنيفها | old_chats | متوسطة | جاهزة |
| conversations | المحادثات (E) — مرحلة ٢ | الرسايل، الشباك، «مستني رد»، التصعيد، الإرسال الفردي، **الإرسال لشريحة**، respond.io | message_log, whatsapp_windows, segments, broadcasts, broadcast_recipients | **صعبة** · منطق «مستني رد» والشرائح متوسطة | **Claude** · فلاتر الشرائح وشاشاتها جاهزة |
| meta | ميتا (M) | الصرف، المطابقة، CAPI، الجماهير | ad_spend_daily, meta_events | الصرف متوسطة · **CAPI والجماهير صعبة** | الصرف جاهز (منقول) · CAPI والجماهير **Claude** |
| assistant | المساعد (Q) — مرحلة ٢ | مسودات، ملخصات، تحليل، **اقتراح أولوية الكارت** | `families.priority_suggested*` عبر حدث (مش كتابة مباشرة) | متوسطة · وكيل الليل **صعبة** | جاهزة · وكيل الليل **Claude** |

> اقتراح الأولوية: المساعد بيطلع حدث `family.prioritySuggested` ووحدة families هي اللي بتكتبه — عشان قاعدة «الكاتب الوحيد للجدول» تفضل سليمة.

---

## ٩ · ترتيب البناء

**موجود في `TASKS.md` بس** — هو المرجع الوحيد للترتيب ومعايير التمام.

---

## ١٠ · التكاملات

### respond.io (مرحلة ٢ — يناير ٢٠٢٧)
- محرك المحادثات: inbox، توزيع بالدور/الأونلاين/الشيفت، قوالب، وكيل AI بالليل، بيانات الإعلان من Click-to-WhatsApp (ctwa_clid).
- السيستم: بيستقبل الرسايل والإسناد (webhook)، بيبعت من خلاله لو الشباك مفتوح والقالب مسموح، وبيزامن المرحلة مع Lifecycle في الاتجاهين **بالمفتاح**.
- Workflows بتاعته مش بتشتغل بتوقيت — **السيستم هو اللي بيحسب مواعيد المتابعة ويبعت في وقتها**.
- **أمان:** كل webhook جاي بيتحقق من توقيعه (HMAC بمفتاح التوقيع) قبل أي معالجة، والطلبات المكررة بتتخطى بـ external_id. الـ API token ومفتاح توقيع الـ webhook الاتنين بيتحطوا من شاشة الإعدادات (للمالك) ويتخزنوا مشفرين (قاعدة v2.3).
- حدود: الجروبات والمكالمات مش بتظهر فيه؛ المحادثات القديمة مش بتتنقل له؛ لازم فتح تطبيق واتساب بيزنس مرة كل ١٤ يوم على الأقل (مهمة متكررة في السيستم للمسؤول)؛ بعد الربط الأجهزة المرتبطة ترجع تتربط؛ كل موظف يبعت محتاج حساب respond.io؛ التكلفة بتزيد بعدد العملاء النشطين في الشهر.

### قيد واتساب على أمريكا (لازم يتطبق في الكود)
ميتا موقفة القوالب التسويقية لأرقام US من أبريل ٢٠٢٥. المسموح: رد خلال ٢٤ ساعة من آخر رسالة للعميل، أي رسالة خلال ٧٢ ساعة من محادثة جت من إعلان واتساب، ورسايل خدمية (تأكيد مواعيد، تذكير دفع). السيستم: عداد شباك على كل كارت، ترتيب المهام حسب الشباك اللي هيقفل الأول، **منع أي قالب `category=marketing` لرقم +1**، والمتابعة من يوم ٧ وبعده بالإيميل (مرحلة ٤) أو مهمة يدوية لحد وقتها.

### ميتا (الصرف: مرحلة ١ · الباقي: مرحلة ٣)
- سحب الصرف يوميًا من الحساب الدولاري (Wahy academy Adv-Acc) عبر Insights API — الكود موجود في الداشبورد الشغال. التوكن في `wrangler secret`.
- الحساب المصري: رفع CSV أو إدخال يدوي شهري بالجنيه + `spend_charged` شامل VAT ١٤٪ ومصاريف البنك + سعر صرف الشهر، والتقرير بيقول حسب على أنهي رقم.
- CAPI: مؤهل، تجربة محجوزة، تجربة حضرت، دفع بقيمته وعملته — `idempotency_key` + سجل نتيجة + تنبيه لو فشل. بيتبعت من handler بعد الطلب، مش جواه.
- **البيانات اللي بتتبعت لميتا:** رقم وإيميل ولي الأمر بس، مُطبَّعين (E.164، lowercase) ومشفرين SHA-256 قبل الإرسال. **ممنوع أي بيانات عن الطفل** (اسم، سن، مستوى). ومشاركة البيانات دي لازم تكون مذكورة في سياسة الخصوصية.
- مطابقة: اللي ميتا بتقوله جنب اللي حصل فعلًا لنفس الفترة والحملة.
- جماهير: الأسر اللي دفعت (مشفرة) لمشابه ١٪، والحاليين للاستبعاد — مع احترام `contact_opt_out`.

### المساعد الذكي (مرحلة ٢ — Workers AI)
مسودات متابعة يراجعها الموظف قبل الإرسال، ملخص أسبوع، تحليل محادثات أسبوعي، **اقتراح أولوية الكارت (ساخن/متوسط/بارد) من إشارات المحادثة** (سأل عن السعر، حدد مواعيد، رد بسرعة، سكت) مع سبب مكتوب — **اقتراح بس، والموظف هو اللي بيغيّر `priority`.** **ممنوع يرسل أي حاجة من غير موافقة بشرية.** حد يومي ثابت جوه 10K neurons. **أقل بيانات شخصية في الـ prompt**: الاسم الأول بس، من غير أرقام أو إيميلات.
**زرار المساعد العائم (قرار أحمد، ٣٠ نوفمبر ٢٠٢٦):** شات بيقرا من بيانات السيستم عن طريق أدوات قراءة ثابتة في الكود (`assistant/tools.ts`) بصلاحية المستخدم نفسه وفلترة صفوفه، على Workers AI بس (البيانات مبتطلعش برّه Cloudflare). مسموح الأسماء والمراحل والأرقام حسب الدور؛ ممنوع تليفونات أو إيميلات أو SQL حر، ومبيعملش أي تغيير. الرد بيتكتب في job بعد الطلب.

---

## ١١ · الصلاحيات والأمان

حساب شخصي لكل فرد، مفيش حساب مشترك.

| الجزء | المالك | الإدارة | التسويق | المبيعات والمتابعة | التنسيق | المدرس |
|---|---|---|---|---|---|---|
| العملاء والمحادثات | كامل | كامل | قراءة | عملاؤه + تعديل | قراءة | — |
| أرقام تليفون الأهالي | كامل | كامل | — | عملاؤه | قراءة | **— (TODO §١٤ س١٣)** |
| التجارب | كامل | كامل | قراءة | حجز وتعديل | حجز وتعديل | تجاربه + التقرير |
| الاشتراكات والجداول والحضور | كامل | كامل | أرقام مجمعة | قراءة | كامل | طلابه بس + تسجيل الحضور |
| ملف المدرس (البيانات، ربط الحساب، التفعيل) | كامل | كامل | — | قراءة | قراءة | ملفه بس (قراءة) |
| إتاحة المدرسين | كامل | كامل | — | قراءة | تعديل | إتاحته بس + تعديلها |
| تقرير التقدم الشهري | كامل | كامل | — | مراجعة وإرسال | مراجعة وإرسال | كتابة لطلابه بس (ميقدرش يبعت للأهل مباشرة) |
| موافقات آراء الأهالي | كامل | كامل | قراءة (الساري بس) | تسجيل | — | — |
| الإرسال لشريحة | كامل | إنشاء + موافقة | إنشاء (مسودة) | إنشاء (مسودة) | — | — |
| الفواتير والمدفوعات | كامل | كامل | إيراد مجمع | تسجيل دفعة | — | — |
| أجور المدرسين والمصاريف | كامل | كامل | — | — | — | حصصه وأجره بس |
| الصرف الإعلاني وتقاريره | كامل | قراءة | كامل | قراءة | — | — |
| لوحة الأرقام وتقرير المالك | كامل | كامل | كامل | أرقام الفريق | — | — |
| الأسعار والخصومات والإعدادات | كامل | كامل | — | — | — | — |
| تصدير البيانات | كامل | كامل | تقارير مجمعة | — | — | — |
| المستخدمين والصلاحيات | كامل | — | — | — | — | — |

### قواعد الأمان (من أول يوم — جزء من الأساس مش وحدة متأخرة)

**الصلاحيات**
- كل route عليه `permission` في `ModuleDef`، والـ middleware بيرفض أي route من غيرها.
- **الفلترة على مستوى الصفوف في الـ query نفسه** (المدرس ← `WHERE teacher_id = :me`، المبيعات ← `assignee_id = :me`)، مش إخفاء في الواجهة.
- الحقول المالية والتليفونات بتتشال من الرد في الـ API لو الدور مش مسموحله — مش بس متتعرضش.

**الدخول**
- كوكي `HttpOnly; Secure; SameSite=Lax` + جلسة بانتهاء + rate limit على تسجيل الدخول.
- **2FA (TOTP — مجاني) إجباري للمالك والإدارة**، اختياري للباقي.
- كلمات السر بـ hash قوي (PBKDF2/scrypt عبر Web Crypto). حماية CSRF على كل طلب كتابة.

**الأسرار والتكاملات**
- **قاعدة ثابتة (v2.3 — أحمد، ٢٩ نوفمبر ٢٠٢٦): أي تكامل محتاج بيانات ربط (مفتاح API، توكن، مفتاح توقيع webhook، ربط OAuth، مفتاح موديل AI خارجي) بيتظبط من شاشة الإعدادات في الواجهة، مش من `wrangler secret`** — زي ما اتعمل مع ميتا وجوجل درايف، وبعدهم respond.io والمساعد الذكي.
  - القيمة بتتخزن في D1 **مشفرة بس** (AES-GCM بـ `src/integrations/credential-crypto.ts`). مفتاح التشفير الرئيسي `INTEGRATION_ENC_KEY` هو الـ secret الوحيد على السيرفر لكل الربطات (بيتحط مرة واحدة وقت النشر).
  - write-only: القيمة مبترجعش للواجهة تاني أبدًا (الحالة بس: مربوط/لأ/آخر اختبار). للمالك بس، وكل حفظ أو استبدال أو فصل بيتسجل في `audit_log` من غير القيمة.
  - زرار «اختبار الاتصال» بيشتغل job بعد الطلب (مفيش اتصال خارجي جوه طلب المستخدم).
  - ممنوع في الكود أو git أو الـ logs أو الأحداث أو الـ jobs payload.
- مفاتيح أمان السيستم نفسه (`TOTP_ENC_KEY`، `INTEGRATION_ENC_KEY`، `BACKUP_ENC_KEY`) بتفضل `wrangler secret` — دي مش ربط بخدمة خارجية.
- الأدوات الخارجية بـ `api_tokens` (hash + scopes)، والـ webhooks بالتحقق من التوقيع.

**بيانات الأهالي والأطفال**
- أقل بيانات ممكنة: مفيش صور أطفال، ولا مدرسة، ولا عنوان.
- `audit_log` append-only، وكل تصدير بيانات بيتسجل فيه (مين، إيه، إمتى).
- **طلب مسح بيانات:** إجراء «إخفاء هوية» للإدارة — بيمسح الاسم والأرقام والإيميل ونصوص الرسايل، ويسيب الأرقام المجمعة (الدفعات والتواريخ) عشان التقارير متتكسرش. الحذف بالعلامة لوحده مش كفاية.
- **جروبات التجارب:** لو أكتر من أسرة في نفس الجروب، الأهالي بيشوفوا أرقام بعض. (TODO §١٤ س١١)
- سياسة خصوصية مكتوبة تذكر: البيانات اللي بنجمعها، مشاركتها مع respond.io وميتا (مشفرة)، وطريقة طلب المسح. (مراجعتها مع متخصص قانوني قبل المرحلة ٤ — خصوصًا بوابة ولي الأمر.)

**النسخ الاحتياطي**
- **النسخ الأساسي = D1 Time Travel** (استرجاع لأي لحظة في آخر ٣٠ يوم). export لـ Google Drive بتاع المالك بيتضاف بعدين. **مفيش R2** (قاعدة v2.2).
- اختبار استرجاع مرة كل شهر على قاعدة staging.

---

## ١٢ · المؤشرات (التعريفات دي تتكتب في الكود زي ما هي)

| المؤشر | المعنى / الحساب |
|---|---|
| محادثة | أي محادثة جديدة بدأت. رقم ميتا: Messaging conversations started · رقم السيستم: عدد الكروت الجديدة |
| محادثة فاضية | مفيش فيها غير رسالة الإعلان الجاهزة، أو مفيش رسالة ظاهرة من العميل |
| Meta lead | محادثة اتحط عليها label محسوب عند ميتا خلال ٧ أيام — رقم ميتا مش تعريفنا |
| عميل مؤهل | جوه السوق + رد على أسئلة التأهيل + مهتم بخدمة بنقدمها |
| تكلفة المحادثة | الصرف ÷ المحادثات |
| CPQL | الصرف ÷ العملاء المؤهلين |
| تكلفة التجربة | الصرف ÷ التجارب (مرة محجوزة ومرة حاضرة) |
| نسبة الحضور | التجارب الحاضرة ÷ المحجوزة |
| نسبة التحويل | من الحاضرة ومن المحادثات — التحويل النهائي هو الدفع |
| تكلفة الأسرة للدفع | الصرف ÷ الأسر الجديدة اللي دفعت |
| CAC | (الصرف + تكلفة المبيعات) ÷ الأسر الجديدة المدفوعة |
| الساعات الشهرية | من `subscriptions` النشطة: lesson_minutes × lessons_per_week × 52 ÷ 12 ÷ 60 |
| الساعات المضافة / الواقفة | فرق الساعات الشهرية من اشتراكات بدأت / وقفت (أو اتغيرت باقتها) في الفترة |
| تكلفة الساعة المضافة | الصرف ÷ الساعات الشهرية المضافة من أسر جديدة |
| ROAS أول شهر | إيراد أول دفعة من الأسر الجديدة ÷ الصرف |
| ROAS عمر العميل | (الهامش الشهري × عمر العميل) ÷ الصرف — تقدير لحد ما الأفواج تدينا العمر الحقيقي |
| نسبة التوقف | الساعات الواقفة ÷ الساعات النشطة أول الشهر |
| أسباب التوقف (تقرير شهري) | عدد الاشتراكات اللي وقفت في الشهر مجمعة حسب `stop_reason_key`، مترتبة من الأكثر، مع الساعات الواقفة لكل سبب والمقارنة بالشهر اللي فات |
| ضغط المدرس | دقايق الجداول الأسبوعية النشطة ÷ `max_weekly_minutes` لكل مدرس |
| تغيير المواعيد | عدد الحصص اللي الأسرة غيرتها أو لغتها في آخر ٣٠ يوم |
| الإيراد | مجموع `payments` (ناقص refunds) بتاريخ الدفع — مش الفواتير |

**قواعد التقارير:**
1. كل رقم جنبه مصدره (ميتا ولا السيستم).
2. طريقتين والتقرير بيقول أنهي: بتاريخ الحدث، أو بتاريخ أول محادثة (دي اللي بنحكم بيها على الإعلانات).
3. أي رقم على أقل من ٢٠ حالة عليه تنبيه «عينة صغيرة».
4. الصرف بالدولار؛ المصري بسعر صرف الشهر ومكتوب جنبه.
5. "اليوم" و"الشهر" في كل التقارير بتوقيت `Africa/Cairo`.

---

## ١٣ · الجودة والبيئات

- **بيئتين:** `staging` و `production` — كل واحدة D1 وsecrets منفصلين. ممنوع تجربة على production.
- **Migrations:** `wrangler d1 migrations` بس، ملف لكل تغيير، ممنوع تعديل migration اتطبقت.
- **Seed:** بيانات تجربة واقعية (أسر في نيويورك وكاليفورنيا، أطفال، مدرسين، اشتراكات، دفعات) — من غير بيانات حقيقية.
- **اختبارات إجبارية** (Vitest):
  - التوقيت: تحويل الإتاحة والجدول لتوقيت العميل **حوالين تواريخ تغيير التوقيت الصيفي في مصر وأمريكا**، والتضارب بين مدد مختلفة.
  - الفلوس: الفاتورة، خصم الأخوات، تخصيص دفعة على كذا فاتورة، الدفع الجزئي، المرتجع، المتأخرات.
  - الصلاحيات: كل دور بيتمنع من اللي مش بتاعه (المدرس ميشوفش طالب مش بتاعه، التسويق ميشوفش إيراد تفصيلي).
  - الأحداث: الـ handler لو اتنفذ مرتين ميكررش الأثر.
  - المهام: الـ Cron لو اتشغل مرتين في نفس اليوم ميطلعش مهام مكررة.
- **المراقبة:** أي حدث `failed` أو Cron مشتغلش في معاده أو webhook بيرفض = مهمة تنبيه للإدارة + سطر في لوحة «صحة السيستم».

---

## ١٤ · أسئلة مفتوحة (ممنوع نخترع إجابتها — حط TODO واسأل)

1. **الفريق:** من بيرد على الواتساب دلوقتي، كام شخص، مواعيد شغلهم بتوقيت مصر؟ كام موظف وكام مدرس هيستخدموا السيستم؟
2. **التجارب:** من بيحجز التجربة ويوزعها على المدرسين، وبيتم إزاي؟
3. **المتابعة:** من مسؤول عن الأسرة بعد التجربة وبعد الاشتراك، ولا المدرس هو اللي على تواصل مع الأهل؟
4. **الدفع:** بيتم إزاي (PayPal / Stripe / تحويل)؟ اشتراك تلقائي ولا يدوي كل شهر؟ الفاتورة على الأسرة ولا على كل طفل؟ **دورة الفوترة شهرية بتاريخ ثابت ولا من تاريخ بداية كل اشتراك؟ ومهلة التأخير كام يوم؟**
5. **الأسعار:** قائمة الأسعار الحالية لكل باقة، **وخصم الأخوات نسبة ولا مبلغ ثابت وقيمته كام**، ومن يوافق على أي خصم تاني. (قائمة أغسطس ٢٠٢٦ تاريخية ولازم تتأكد.)
6. **الترشيحات:** اعتماد مكافأة الترشيح وعرض رمضان من المالك.
7. **الواتساب:** تأكيد الرقم الرسمي للإعلانات والسيستم (فيه رقمين باسم الأكاديمية)، والموافقة على ربطه بـ respond.io.
8. **ميتا:** التأكد إن إرسال التحويلات متاح في باقة Growth بتاعة respond.io، ولو لأ نربط Conversions API مباشرة.
9. **البيانات القديمة:** قائمة المشتركين من يونيو، أي تسجيل قديم لنتايج التجارب، أسباب التوقف اللي بيسمعوها.
10. **الفلوس:** الإيراد الشهري الفعلي، المصاريف الثابتة، أجر المدرس في الساعة (للإدارة بس) — **وهل بيتغير حسب المادة أو مدة الحصة؟**
11. **جروبات التجارب:** كل تجربة في جروب لوحدها (الأسرة + المدرس + الأكاديمية) ولا أكتر من أسرة في نفس الجروب؟ و«مستني لينك الجروب» مرحلة لوحدها في respond.io ولا جزء من «تجربة محجوزة»؟
12. **الإسناد:** لو الأسرة ضغطت على أكتر من إعلان، نحسبها لأول إعلان (المقترح) ولا لآخر إعلان؟
13. **المدرس والأهالي:** المدرس محتاج يشوف رقم ولي الأمر ولا التواصل كله عن طريق الجروب والأكاديمية؟
14. **الإجازات:** رمضان والأعياد والإجازات بتوقف الحصص والفوترة ولا بتتعوض؟ وإجازة المدرس بيتعمل لها بديل ولا الحصة بتتأجل؟
15. **تقرير التقدم:** إيه الحقول اللي المدرس بيملاها بالظبط؟ وبيتبعت للأهل إمتى في الشهر وبأي شكل (رسالة نصية / صورة / PDF)؟
16. **آراء الأهالي:** الموافقة بتتاخد إزاي (رسالة واتساب مكتوبة كفاية ولا فورم)؟ وهل هنستخدم صوت أو صورة أطفال في أي إعلان؟ (المقترح: لأ.)
17. **الحدود الافتراضية:** كام تغيير مواعيد في ٣٠ يوم يعتبر «كتير»؟ وطلب الترشيح من نفس الأسرة مرة كل كام يوم؟ وإيه التقييم اللي يعتبر «تقرير كويس»؟

**ملاحظة:** الملف ده مفيهوش أي سعر أو خصم أو خدمة جديدة. الأسعار والخصومات بتتحط من الإدارة بعد ما تتأكد. الخدمات المؤكدة بس: جلسات مباشرة مع معلمين من الأزهر، تصحيح التلاوة، التجويد، التحفيظ والمراجعة، حلقات القرآن، الدراسات الإسلامية، وقواعد اللغة العربية.

---

## ١٥ · معايير نجاح السيستم

| المعيار | المرحلة |
|---|---|
| كل محادثة جديدة ليها كارت، وكل كارت عليه مصدر وخطوة جاية ومسؤول | ١ (الكروت بتتعمل يدوي) · ٢ (تلقائي من respond.io) |
| نقدر نطلع في أي يوم: كام تجربة اتحجزت، كام حضرت، كام اشتركت، كام دفعت — لأي فترة | ١ |
| تقرير الساعات المضافة والواقفة بيطلع من السيستم ويطابق شغل الفريق، من غير تقرير يدوي | ١ |
| الإيراد الشهري في السيستم بيطابق اللي دخل فعلًا | ١ |
| مفيش ولي أمر مستني رد أكتر من ساعة في وقت الشغل من غير ما حد يشوفه | **٢** (محتاج الرسايل الداخلة من respond.io) |
| قبل رجوع الإعلانات: تكلفة الأسرة المدفوعة لكل إعلان، وميتا بتستلم حدث الدفع | ٣ |

## قاعدة الأساس المشترك (قرار المالك 2026-12-04)
أي فيتشر جديدة بتظهر في صفحة، لو أثبتت نفسها، بتترقى لأساس مشترك في السيستم كله، وأي توسع جديد بيتبني عليها من أول يوم. مش البحث بس: الفلترة، الشاتر الموحد، رسائل الخطأ، الترقيم، الصلاحيات.
- البحث: كل شاشة فيها بحث بتستخدم SearchInput وuseDebouncedValue من src/web/search.tsx، وعلى السيرفر nameSearchClause/phoneSearchClause من src/shared/search.ts. ممنوع input بحث جديد بره المكوّن، وممنوع نسخة debounce محلية في أي شاشة.
- التطبيع: همزات، تاء مربوطة، ألف مقصورة، تشكيل، مسافات متعددة، وأرقام عربية-هندية — كله في طبقة البحث المشتركة.
- الفلترة/الـdomain: حقول من whitelist وعمليات ثابتة وقيم parameterized. مفيش SQL من نص المستخدم. تجميع مستويين كتير عليه: التالت يتسأل قبل التنفيذ.
- الحفظ: saved_searches مربوطة بالمستخدم والشاشة، وبتخزن domain مش نص.

## كاش القراءة (٤ ديسمبر)
- القوايم الثابتة (لابلز وقوائم مرجعية) بتتقرأ بـ`LABELS_STALE_MS` (٦٠ ثانية) عبر `useResource`: نفس المفتاح جوّ المدة بيرجع من الكاش بدل طلب.
- شاشات الفلوس (الفواتير، الدفعات، الدفاتر، المرتبات، المصروفات، الأسعار، الخزينة، التدقيق) مالهاش كاش: `staleMs = 0` (الافتراضي) عشان أي رقم فلوس يبقى من السيرفر.
- خطة الإبطال: `advanceApiSession()` (تغيير مستخدم/صلاحيات) بيفضّي الكاش كله، و`reload()` على أي قائمة بيمسح مفتاحها، وأي mutation بينجح بينادي `reload()` للقائمة الليها. مفيش كاش مشترك بين مستخدمين.

## Performance profile
(٧ ديسمبر ٢٠٢٦ — فحص قايمة السرعة بند بند؛ التقرير الكامل في PR فهارس 0175)
- **الحجم: S.** أكاديمية واحدة، فريق ~١٠–٢٠ مستخدم في نفس الوقت كحد أقصى، أكبر الجداول (lessons، events، audit_log، jobs) عشرات الآلاف صف في السنة، والأسر بالآلاف. كله على Workers + D1 المجاني.
- **اللي بيتعمل:** فهرس لأي استعلام قايمة/بحث على جدول بيكبر (ترتيب ثابت `..., id` من الفهرس من غير TEMP B-TREE)، keyset cursor للقوايم اللي بتكبر، حد أعلى على السيرفر بـ`parseLimit`، كاش قصير على العميل للقوايم الثابتة بس (`LABELS_STALE_MS`)، الصور بمقاس العرض.
- **اللي مش بيتعمل (أكبر من الحجم):** CDN/KV/Cache API لبيانات API، Redis، read replicas، materialized views، virtual scrolling، فهرسة كل FK في جداول دفتر مالية append-only محدش بيفلتر بيها، skeleton مفصّل لكل شاشة (فيه `LoadingState` مشترك).
- **ممنوع كاش:** الفلوس والدفاتر والوقت الحقيقي (`staleMs = 0`) — زي «كاش القراءة» فوق.
- **التحقق:** أي فهرس جديد في ميجريشن + تيست `EXPLAIN QUERY PLAN` (مثال `test/perf-0175-query-plans.test.ts`).
