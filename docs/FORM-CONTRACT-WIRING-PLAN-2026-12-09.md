# خطة توصيل الشاشات على عقد الحقول الإجبارية — مقيسة على `1ab7245a`

مقياس على main الحالي (`1ab7245a`، ٩ ديسمبر ٢٠٢٦). الجرد القديم (٢٢ بند على `389d5fc4`) سابق لدمج العقد، فأرقامه اتغيّرت: العقد والنجمة والملخص والهوك موجودين خلاص، واللي فاضل هو **التوصيل**.

## الحالة في سطر

- **على العقد خلاص (٢):** `billing/ui/StaffPayroll.tsx` و`billing/ui/Corrections.tsx` (PR #169).
- **في هذا الباتش (٢):** `families/ui/FamilyForm.tsx` و`teachers/ui/TeacherForm.tsx`.
- **فاضل (٢٤):** ١٧ شاشة فيها تحقق مكتوب بإيد جوه الشاشة، و٧ شاشات فيها `required` بس من غير أي تحقق.
- **النجمة:** متغطية بالكامل. الخمسة اللي في الجرد + `SearchSelect` بيرسموها من `RequiredMark`، والتكرار ممنوع بـ`RequiredMarkContext`. **مفيش حقل بياخد `required` وبرّه `RequiredMark`.**

## جدول ١ — شاشات فيها تحقق مكتوب جوه الشاشة (النقل هو الشغل الحقيقي)

| الشاشة | الشكل الحالي (دليل) | اللي يتشال | اللي يتحوّل |
| --- | --- | --- | --- |
| `billing/ui/Prices.tsx` | `focusMissing()` بتلف على أول `input/select` فاضي (`:95`) + `valid` محسوب (`:100`) | الدالة + `shown` | specs: الباقة (select إجباري)، السعر (rule: رقم موجب)، تاريخ السريان |
| `billing/ui/Staff.tsx` | `reason` + `focusMissing()` (`:31–38`) | `focusMissing` | specs للحقول الإجبارية + `rule` للسبب |
| `billing/ui/PaymentForm.tsx` | `amountIssue` لكل سطر + `required` على التخصيصات (`:116–125`) | `amountIssue` اليدوي | specs للسطر (مجموعة) + `moneyAmount` / `moneyOverMax` من الكتالوج |
| `billing/ui/Expenses.tsx` | `badField` + `invalid` على كل حقل (`:188–193`) | `badField` | specs (تصنيف/جهة/عملة/مبلغ/تاريخ/وصف) + `kind:'date'` للتاريخ |
| `billing/ui/Payroll.tsx` | `missing` بوليان + `'ناقص: '+first` + خريطة `getElementById` (`:94–99`) | البوليان + خريطة المعرّفات + البانر (`:112`) | specs للمدرس/التصنيف/الفترة/المبلغ/العملة |
| `billing/ui/MetaSpend.tsx` | `invalid` فترة + `<p role="alert">` (`:26`, `:49`) | الرسالة الجوهة | spec للمجموعة (من/إلى) بقاعدة `numberRange`-style |
| `subscriptions/ui/SubscriptionForm.tsx` | `focusMissing()` (`:100`) + `<ErrorState code="form_invalid"/>` (`:141`) | `focusMissing` + `invalid` | specs (أسرة/مدرس/باقة/خطة) |
| `tasks/ui/TaskForms.tsx` | `valid` + `focusMissing()` (`:36`, `:55`) | `focusMissing` | specs للعنوان/الموعد (`CairoDateTimeField` → `kind:'date'`) |
| `trials/ui/BookingForm.tsx` | `invalid` + بانر عام (`:54`) | البانر | specs (مدرس/مدة/تاريخ) |
| `trials/ui/TrialReportForm.tsx` | `reportBody` + بانر (`:12–13`) | البانر | specs (مستوى/خطة/حصص) |
| `teachers/ui/WeeklyAvailability.tsx` | `slotChange` + بانر (`:21`, `:34`) | البانر | specs (اليوم/من/إلى/المنطقة) — `slotChange` يفضل كباني للـbody |
| `families/ui/FamilyChildren.tsx` | `childChange` + بانر (`:44`, `:57`) | البانر | specs (اسم/سن/سنة ميلاد) |
| `families/ui/FamilyContacts.tsx` | `contactChange` + بانر (`:32–37`) | البانر | specs (رقم/علاقة) |
| `families/ui/FamilyQualification.tsx` | تحقق داخلي في `submit` (`:15`, `:24`) | الشرط الجوهي | spec لكل سؤال |
| `conversations/ui/Broadcasts.tsx` | `focusSegment()` + `getElementById` (`:74`) | الدالة | specs (اسم الشريحة/الفلتر) |
| `meta/ui/MetaConnection.tsx` | `missing` + `mutation.message` (`:42`) | `missing` | specs (معرّف الحساب/التوكن) |
| `paylinks/ui/FamilyPayLinks.tsx` | إجراء إغلاق قسري بحقل واحد (`:43`) | — | spec واحد (سبب الإغلاق) |

## جدول ٢ — شاشات فيها `required` بس من غير تحقق (الملخص + الفوكس هم الفايدة)

| الشاشة | الحقول | ملاحظة |
| --- | --- | --- |
| `core/ui/Login.tsx` | ٧ | شاشة دخول: تحتاج specs بس، بدون ملخص كبير (شكل مختلف) |
| `core/ui/Users.tsx` | ٤ | فيها `createError.field` من السيرفر — تتحوّل لـ`FieldSpec` برسالة كود |
| `core/ui/Account.tsx` | ٣ | تغيير كلمة السر + تأكيد |
| `conversations/ui/Templates.tsx` | ٥ | قوالب الرسايل |
| `subscriptions/ui/PauseForm.tsx` | ١ | تاريخ الاستئناف |
| `subscriptions/ui/StopForm.tsx` | ١ | سبب الإيقاف + ملاحظة |
| `pipeline/ui/MoveCardDialog.tsx` | ٢ | المرحلة + السبب |

## جدول ٣ — شاشات لسه على `invalid` + بانر عام (نفس العائلة، أولوية أقل)

`subscriptions/ui/AttendanceForm.tsx` · `subscriptions/ui/LessonChangeForm.tsx` · `subscriptions/ui/SubstituteForm.tsx` · `subscriptions/ui/ProgressReportPage.tsx` · `families/ui/FamilyPhase2.tsx` · `families/ui/PreapprovedMessages.tsx` · `teachers/ui/AvailabilityPreview.tsx` · `billing/ui/MetaSpend.tsx` (فلتر) · `conversations/ui/RespondioConnection.tsx` · `core/ui/AcademySettings.tsx` · `core/ui/ConfigGroup.tsx` · `reports/ui/ReportComponents.tsx`

## خارج النطاق (فلاتر وأشرطة تحكم وشاشات عرض — مفيش حفظ سجل)

`assistant/ui/AssistantChat.tsx` · `billing/ui/invoice/InvoicePageScreen.tsx` · `conversations/ui/Conversations.tsx` · `subscriptions/ui/{SubscriptionList,LessonList,ConflictList,LessonLink,ResumeForm}.tsx` · `reports/ui/{AdsReport,MarketingAdsReport}.tsx` · `teachers/ui/TeacherLinkForm.tsx` · `web/PublicPages.tsx`

## الدفعات المقترحة (باتش لكل دفعة، تستاته معاه)

1. **تمّت:** `FamilyForm` + `TeacherForm` (باتش واحد، أهم شاشتين).
2. **الفلوس أولًا:** `PaymentForm` + `Prices` + `Expenses` (أعلى churn، وكلهم بيمسّوا مبالغ).
3. **المرتبات والمصروفات:** `Payroll` + `MetaSpend` + `Staff`.
4. **المواعيد:** `SubscriptionForm` + `PauseForm` + `StopForm` + `AttendanceForm` + `LessonChangeForm` + `SubstituteForm`.
5. **التجارب والمدرس:** `BookingForm` + `TrialReportForm` + `WeeklyAvailability` + `AvailabilityPreview`.
6. **أجزاء الأسرة والرسايل:** `FamilyChildren` + `FamilyContacts` + `FamilyQualification` + `PreapprovedMessages` + `Templates` + `Broadcasts`.
7. **الدخول والإعدادات:** `Login` + `Users` + `Account` + `AcademySettings` + `ConfigGroup` + `RespondioConnection` + `MetaConnection` + `MoveCardDialog` + `FamilyPayLinks`.

## قاعدة الترتيب مع برنامج SearchSelect

لكل شاشة: **SearchSelect الأول، والعقد بعده على النسخة المستقرة**. الاتنين بيعيدوا كتابة نفس سطور الحقول، والتوازي معناه كل شاشة تتعاد كتابتها مرتين.

## التزامات فنية اتأكدت في هذا الباتش

- العقد بياخد `FieldSpec<V>` والنتيجة `{valid, errors:[{name,label,id,message}]}`؛ الترتيب = ترتيب الخانات في المصفوفة.
- الصفوف المتكررة (أرقام التواصل) لكل صف `id` خاص، فالملخص بيودّي على الصف الغلط بالذات — و`errorForId` هي اللي الشاشة بتقرا بيها.
- `form.general` (قاعدة D9): الرسالة العامة بتظهر بس لما مفيش خطأ خانة محدد. لو السيرفر أو قاعدة العمل رفضت بيانات الخانات سليمة، دي الحالة الوحيدة اللي بتاخد `<ErrorState code="form_invalid"/>`.
- **رسالة الخانة المحددة:** `validateFields(specs, values, problems)` و`useValidatedForm(..., problems)` بياخدوا خريطة `id/name → رسالة`. الحقل اللي بيرفض القيمة بنفسه (نطاق تاريخ مثلًا) بيبعت السبب للعقد، فالملخص بيعرض السبب الحقيقي بدل «إجباري». أي شاشة فيها `DateField` بـ`min/max` لازم تمرر `onBoundIssue` في الخريطة دي — وإلا الملخص هيقول «إجباري» على خانة مليانة بتاريخ مرفوض.
- `FormErrorSummary` بيرسم `role="alert"` واحد في الصفحة عن طريق `FormNotices` — أي رسالة خطأ تانية في الشاشة لازم تكون تحت الحقل مش تنبيه تاني.
