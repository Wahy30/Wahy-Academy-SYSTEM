// الصلاحيات (CLAUDE.md §١١). مصدر واحد: مصفوفة الأدوار دي.
// القاعدة: كل route عليه permission، والـ middleware بيرفض أي route من غيرها وقت التسجيل.
// الـ scope بيوصل للـ service وهو اللي بيفلتر في الـ query نفسه (مش إخفاء في الواجهة).
import type { Role } from './types';

export const PERMISSIONS = [
  // العملاء والمحادثات
  'families.read',
  'families.write',
  'families.phones.read',
  // مهمة ٣: الإدارة بس (المالك + الإدارة) — دمج كارتين، إخفاء الهوية (طلب مسح بيانات)، اعتماد مكافأة الترشيح
  'families.merge',
  'families.anonymize',
  'referrals.approveReward',
  // المدرسين (مهمة ٥): الملف والإتاحة. الأجور تحت payroll.*
  'teachers.read',
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  'teachers.hours.read',
  'teachers.write', // الملف وربط الحساب والتفعيل — الإدارة بس
  'teachers.availability.write', // الإتاحة: المدرس لنفسه (own)، التنسيق (all)
  // التجارب
  'trials.read',
  'trials.write',
  'trials.report',
  // الاشتراكات والجداول والحضور
  'subscriptions.read',
  'subscriptions.write',
  'subscriptions.attendance',
  'subscriptions.aggregate',
  // قرار ٩ ديسمبر ٢٠٢٦ (اختيار الأب): كشف المدرس الشهري (حصص/ساعات/تقارير/تقييم لكل مدرس) صلاحية مستقلة.
  // مش `subscriptions.aggregate` — التسويق شايلها، وكان بيوصل الكشف ويرجّع `teacher_id` لكل صف.
  // ومش `teachers.hours.read` — دي المدرس شايلها بنطاق own، وكانت هتجاوب «المدرس يشوف كشفه؟» من غير قرار.
  'teacherReports.read',
  // تقرير التقدم الشهري
  'progressReports.read',
  'progressReports.write',
  'progressReports.review', // الإرسال لولي الأمر — للسيلز والمنسق
  // قرار ٩ ديسمبر ٢٠٢٦ (تصويت الوكلاء ٢-٠): الاعتماد صلاحية صريحة للمالك والإدارة بس.
  // قبل كده `approve` و`review` كانوا معلنين progressReports.review (السيلز والمنسق شايلينها للإرسال)
  // والدالة نفسها بتشترط مالك/أدمن، فالإعلان كان أوسع من الحارس. الإعلان بقى الحقيقة.
  'progressReports.approve',
  // موافقات آراء الأهالي
  'consents.read',
  'consents.record',
  // الإرسال لشريحة
  'broadcasts.draft',
  'broadcasts.approve',
  // فواتير الأسر
  'billing.read',
  'billing.recordPayment',
  // الخيار أ (قرار أحمد، 1:06 ص): إلغاء/إرجاع فاتورة صادرة صلاحية صريحة — المالك والإدارة بس، ومفيش إلغاء مباشر للصادرة.
  'billing.voidInvoice',
  // قرار ٩ ديسمبر ٢٠٢٦ (طلب أحمد: «شوف أودو بيعمل ايه واعمل زيه»): الرجوع لمسودة صلاحية مستقلة عن الإلغاء،
  // لأنها بتعكس قيد إصدار مرحّل. المالك والإدارة افتراضيًا، وقابلة للتعديل من شاشة الصلاحيات.
  // المحاسب مش عليها دلوقتي (وإن كان ده قرار المنسق): قاعدة البيانات بترفض مسودة فاتورة من غير مالك/إدارة —
  // تريجر billing_draft_discount_role (0036) بيربط صف تاريخ المسودة بالمستخدم وبيفتح لـ role IN ('owner','admin') بس،
  // وتريجر billing_draft_history_guard (0034) بيشترط نفس الحاجة. المحاسب مخزّن role='coordinator' + role_key='accountant'،
  // فمش بيدخل. توسيعها للمحاسب محتاج إعادة بناء جدول invoice_draft_history (الـCHECK على actor_role) — شغل منفصل.
  'billing.returnToDraft',
  // قرار أحمد (٧ ديسمبر ٢٠٢٦): اعتماد الإشعار الدائن صلاحية صريحة للمالك والإدارة بس — قبل كده الراوت كان معلن
  // billing.recordPayment (المحاسب شايلها) والدالة نفسها بتشترط owner/admin، فالإعلان كان مضلّل. الإعلان بقى الحقيقة.
  'billing.creditNoteApprove',
  // قرار 9 ديسمبر 2026: اعتماد/رفض طلب دفع صلاحية صريحة للمالك والإدارة — كانت معلنة billing.recordPayment
  // والخدمة بتشترط مالك/أدمن، فالإعلان كان بيكدب على الحارس.
  'billing.paymentRequestApprove',
  // قرار 9 ديسمبر 2026: الإعلان يوصف الحارس بالحرف — إخفاء هوية موظف (المالك بس) وصحة الدفتر (المالك والإدارة).
  // قبل كده الراوتين كانوا معلنين billing.recordPayment (المحاسب شايلها) والخدمة بترفضه جوه ledgerAuth.
  'billing.staffAnonymize',
  'billing.ledgerHealth',
  // قرار ٩ ديسمبر ٢٠٢٦ (طلب الأب بعد تصويت الوكلاء): الإنهاء اليدوي للينك عالق صلاحية صريحة للمالك والإدارة والمحاسب.
  // الراوت كان معلن billing.recordPayment اللي السيلز شايلها كمان، فالإعلان كان أوسع من الحارس بدور واحد.
  'billing.paylinkForceClose',
  // قرار 9 ديسمبر 2026 (جرد كل الراوتس): الإعلان يوصف الحارس — صلاحيات صريحة بدل إعلان أوسع من الحراسة.
  'settings.backup',
  'system.jobs',
  'subscriptions.admin',
  'reports.executive',
  // قرار أحمد (رِلي المنسق 1:40 ص): ملاحظات داخلية على الفاتورة، وقراءة القيد — صلاحيتان مستقلتان.
  // الموظف اللي بيكتب ملاحظات مش لازم يمسك فلوس، وقراءة القيد مش لازم تكون معاها صلاحية تسجيل دفع.
  'billing.notes',
  // الشاتر الموحد (5 ديسمبر): قراءة الخط الزمني وكتابة رسالة/ملاحظة. الصلاحية دي بتفتح الراوت بس —
  // والـ service بيشترط صلاحية المجال نفسه (billing.read/billing.notes… إلخ) لكل نوع كيان، فمفيش توسيع.
  'chatter.read',
  'chatter.post',
  // مراجعة الفواتير (أحمد 5 ديسمبر، المجموعة 2): علامة «تمت المراجعة» — مستقلة عن أي صلاحية فلوس تتحرك.
  'billing.review',
  // إقفال الفترات (أحمد 5 ديسمبر): إعادة الفتح تفضل للمالك فقط بسبب إلزامي، والصلاحية دي للإقفال.
  'billing.periodClose',
  'billing.readLedger',
  'billing.revenueAggregate',
  // أجور المدرسين والمصاريف
  'payroll.read',
  'payroll.manage',
  // الصرف الإعلاني
  'adSpend.read',
  'adSpend.manage',
  // لوحة الأرقام وتقرير المالك
  'reports.read',
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  'tasks.read', // Q17 pilot read matrix.
  'tasks.write', // Q17 team-delegated: owner/admin only through FULL.
  // الأسعار والخصومات والإعدادات
  'settings.manage',
  'imports.manage', // Task 8a: owner/admin only.
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  'imports.oldChats.manage', // Owner-only historical archive upload/review/convert.
  // تصدير البيانات
  'export.full',
  'export.aggregate',
  // المستخدمين والصلاحيات
  'users.manage',
  // تشغيل السيستم (صحة السيستم، الأحداث الفاشلة، الـ jobs)
  'system.health',
  // حسابي (مهمة ٢): بياناتي، الخروج، تغيير كلمة السر، قراءة الأسماء المعروضة — لكل مستخدم داخل
  'account.self',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * route عام من غير دخول. مسموح على GET بس، ومبيكتبش في D1 (التسجيل بيرفض غير كده).
 * لازم يتكتب صراحة — route من غير permission خالص بيترفض.
 */
export const PUBLIC = 'public' as const;

/**
 * route عام بيكتب (تسجيل الدخول، 2FA، webhooks): أي method، بس لازم `guard` في الـ RouteDef
 * والـ guard ده ليه تنفيذ فعلي متسجل في وحدة (وإلا التسجيل بيرفض). الـ guard بيشتغل قبل الـ handler.
 */
export const PUBLIC_GUARDED = 'public_guarded' as const;
export type RoutePermission = Permission | typeof PUBLIC | typeof PUBLIC_GUARDED;

export function isPermission(x: unknown): x is Permission {
  return typeof x === 'string' && (PERMISSIONS as readonly string[]).includes(x);
}

/**
 * نطاق الصلاحية — الـ service بيترجمه لشرط في الـ query:
 * - all: كل الصفوف
 * - own: صفوفه بس (المبيعات ← assignee_id = :me · المدرس ← teacher_id = :me)
 * - team: أرقام الفريق (المبيعات في لوحة الأرقام)
 * - active_only: الساري بس (التسويق في موافقات الآراء ← withdrawn_at IS NULL)
 */
export type Scope = 'all' | 'own' | 'team' | 'active_only';

type Grants = Partial<Record<Permission, Scope>>;

const FULL: Grants = Object.fromEntries(PERMISSIONS.map((p) => [p, 'all'])) as Grants;

/** مصفوفة CLAUDE.md §١١ حرفيًا. أي خانة «—» = مفيش grant. */
export const ROLE_GRANTS: Record<Role, Grants> = {
  owner: FULL,
  admin: (() => {
    const g: Grants = { ...FULL };
    delete g['users.manage']; // المستخدمين والصلاحيات: المالك بس
    delete g['adSpend.manage']; // الصرف الإعلاني: الإدارة قراءة
    delete g['imports.oldChats.manage']; // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    delete g['billing.staffAnonymize']; // إخفاء هوية الموظف: المالك بس، زي users.manage
    delete g['settings.backup']; // النسخ الاحتياطي: المالك بس
    delete g['system.jobs']; // تشغيل الجوبز يدويًا: المالك بس
    return g;
  })(),
  // المصفوفة النهائية لدور المحاسب (قرار أحمد 5 ديسمبر، تصويت 2/2): قراءة كل المالية + تسجيل وتسوية المدفوعات
  // + إلغاء المسودات + الإشعارات الدائنة والمرتجعات + القيود اليدوية + إقفال الفترات.
  // قرار 5 ديسمبر 2026، تصويت 4-0 (شات جي بي تي، جيميناي، كودكس، دوت): القراءة مسموحة للمحاسب — يقرأ دليل الحسابات (الكود والاسم والنوع والحالة)
  // وأسعار الصرف وتاريخ السعر المرتبط بالقيد. الكتابة والإعدادات للمالك بس.
  // ممنوع: إعادة فتح فترة، تعديل/إعداد دليل الحسابات (إضافة/تعديل/إيقاف حساب، الحسابات الافتراضية، قواعد الترحيل)،
  // تعديل أسعار العملات وإعادة الترقيم، إلغاء فاتورة مرحّلة، وحذف/تعديل قيد مرحّل.
  accountant: {
    'account.self': 'all',
    'families.read': 'all',
    'billing.read': 'all',
    'billing.readLedger': 'all',
    'billing.revenueAggregate': 'all',
    'billing.notes': 'all',
    'billing.review': 'all',
    'billing.recordPayment': 'all',
    // قرار ٩ ديسمبر ٢٠٢٦: المحاسب بيكمّل إلغاء اتبعت خلاص ويحوّل اللينك العالق لـ«محتاج مراجعة» — مش بيفتح ولا بيقفل قناة تحصيل.
    'billing.paylinkForceClose': 'all',
    // قرار 9 ديسمبر 2026 (طلب الأب): المحاسب لازم يقدر يأكد إشعار دائن — التأكيد مش إنشاء،
    // والمنشئ مايأكدش بنفسه (guardDistinctConfirmer). البوابة CN هي اللي بتسمحله.
    'billing.creditNoteApprove': 'all',
    // قرار المنسق 5 ديسمبر (Q53): إقفال الفترة مش من شغل المحاسب — المصفوفة كانت بتدّي المفتاح
    // والسيرفر بيرفضه (Gate L للمالك)، فالظاهر كان بيقول حاجة والتطبيق حاجة تانية. المفتاح اتشال.
    'chatter.read': 'all',
    'chatter.post': 'all',
    // قرار 7 ديسمبر 2026: المحاسب بيفوتر الاشتراكات، فمن غير قراءتها الشاشة بتفتحله والتطبيق يرفض.
    'subscriptions.read': 'all',
    'payroll.read': 'all',
    'adSpend.read': 'all',
    'reports.read': 'all',
    // قرار ٧ ديسمبر ٢٠٢٦ (بند أحمد ٤): المحاسب محتاج قايمة المدرسين عشان المرتبات.
    // اللي بيرجع: الاسم والنوع والمواد واللغات والسعة الأسبوعية والحالة وتاريخ التحديث ومعرّف الحساب —
    // مفيش رقم قومي ولا جواز ولا عقود (مش موجودة أصلًا في جدول `teachers`)، ومفيش لينك حصة.
    'teachers.read': 'all',
  },
  marketing: {
    'account.self': 'all',
    'families.read': 'all',
    'trials.read': 'all',
    // قرار 7 ديسمبر 2026: الشاتر بيظهر لأي حد عنده قراءة على السجل — التسويق بيقرا الأسر والتجارب.
    'chatter.read': 'all',
    'subscriptions.aggregate': 'all',
    'consents.read': 'active_only',
    'broadcasts.draft': 'all',
    'billing.revenueAggregate': 'all',
    'adSpend.read': 'all', // الصرف الإعلاني قراءة بس للتسويق (افتراضي تصميم قابل للعكس بانتظار تأكيد المالك)
    'reports.read': 'all',
    'export.aggregate': 'all',
  },
  sales: {
    'account.self': 'all',
    'families.read': 'own',
    'families.write': 'own',
    'families.phones.read': 'own',
    // مهمة ٥: المبيعات بتحجز التجارب من إتاحة المدرسين (مهمة ٦) — قراءة بس.
    'teachers.read': 'all',
    'trials.read': 'all',
    // قرار المالك (مهمة ١): تجارب كل العملاء دلوقتي. TODO(لما ييجي موظفين مبيعات جداد): 'own' (D-SCOPE: لسه مقترح، المالك ماشافهوش).
    'trials.write': 'all',
    'subscriptions.read': 'all',
    'progressReports.read': 'all',
    'progressReports.review': 'all',
    'consents.read': 'all',
    'consents.record': 'all',
    'broadcasts.draft': 'all',
    // decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
    'billing.recordPayment': 'own',
    // قرار 7 ديسمبر 2026: اللي بيسجل الدفعة لازم يقرا الفاتورة اللي بيدفع عليها.
    // GET /billing/invoices و/billing/payments و/billing/payment-requests كلهم billing.read،
    // فمن غير المفتاح ده المبيعات بتاخد 403 على شاشة الفاتورة وقايمة طلبات الدفع.
    'billing.read': 'own',
    // قرار المالك 5 ديسمبر 2026 (Q55، معيار أودو): الشاتر بيظهر لأي حد عنده قراءة على السجل،
    // والمبيعات بتفتح أسرها فلازم تشوف سجلها. قراءة بس — مفيش chatter.post.
    'chatter.read': 'own',
    'adSpend.read': 'all',
    'reports.read': 'team',
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    'tasks.read': 'own',
  },
  coordinator: {
    'account.self': 'all',
    'families.read': 'all',
    'families.phones.read': 'all',
    // مهمة ٥ (قرار المالك): التنسيق بيجدول ← يعدّل الإتاحة. الملف والحساب والأجور للإدارة بس.
    'teachers.read': 'all',
    'teachers.hours.read': 'all',
    'teachers.availability.write': 'all',
    'trials.read': 'all',
    'trials.write': 'all',
    'subscriptions.read': 'all',
    'subscriptions.write': 'all',
    'subscriptions.attendance': 'all',
    'subscriptions.aggregate': 'all',
    'teacherReports.read': 'all',
    'progressReports.read': 'all',
    'progressReports.review': 'all',
    // قرار 7 ديسمبر 2026: نفس القاعدة — التنسيق عنده قراءة على الأسر والاشتراكات والتجارب، فالشارت لازم يبان له.
    'chatter.read': 'all',
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    'tasks.read': 'all', // Operational family/teacher rows only; enforced by Tasks SQL.
  },
  teacher: {
    'account.self': 'all',
    // TODO(§١٤ س١٣): المدرس يشوف رقم ولي الأمر؟ لحد الإجابة: لأ (مفيش families.phones.read).
    // مهمة ٥ (قرار المالك): المدرس بيشوف ملفه بس (teachers.user_id = :me) ويعدّل إتاحته هو بس.
    'teachers.read': 'own',
    'teachers.hours.read': 'own',
    'teachers.availability.write': 'own',
    'trials.read': 'own',
    'trials.report': 'own',
    'subscriptions.read': 'own',
    'subscriptions.attendance': 'own',
    'progressReports.read': 'own',
    'progressReports.write': 'own', // ميقدرش يبعت للأهل مباشرة (مفيش progressReports.review)
    'payroll.read': 'own',
  },
};


/** الاسم العربي لكل صلاحية — قاموس واحد بتقرأ منه شاشة صلاحيات الأدوار. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  'families.read': 'قراءة الأسر',
  'families.write': 'تعديل الأسر',
  'families.phones.read': 'قراءة أرقام التواصل',
  'families.merge': 'دمج الأسر',
  'families.anonymize': 'إخفاء هوية الأسرة',
  'referrals.approveReward': 'اعتماد مكافأة الترشيح',
  'teachers.read': 'قراءة المدرسين',
  'teachers.hours.read': 'قراءة ساعات المدرسين',
  'teachers.write': 'ملف المدرس وربط الحساب',
  'teachers.availability.write': 'تعديل إتاحة المدرسين',
  'trials.read': 'قراءة التجارب',
  'trials.write': 'حجز وتعديل التجارب',
  'trials.report': 'تقرير التجربة',
  'subscriptions.read': 'قراءة الاشتراكات',
  'subscriptions.write': 'تعديل الاشتراكات',
  'subscriptions.attendance': 'تسجيل الحضور',
  'subscriptions.aggregate': 'أرقام الاشتراكات المجمعة',
  'teacherReports.read': 'قراءة كشف المدرس الشهري',
  'progressReports.read': 'قراءة تقارير التقدم',
  'progressReports.write': 'كتابة تقارير التقدم',
  'progressReports.review': 'إرسال تقارير التقدم لولي الأمر',
  'progressReports.approve': 'اعتماد تقارير التقدم',
  'consents.read': 'قراءة موافقات الآراء',
  'consents.record': 'تسجيل موافقات الآراء',
  'broadcasts.draft': 'إعداد الإرسال لشريحة',
  'broadcasts.approve': 'اعتماد الإرسال لشريحة',
  'billing.read': 'قراءة الفواتير',
  'billing.recordPayment': 'تسجيل المدفوعات',
  'billing.voidInvoice': 'إلغاء فاتورة صادرة',
  'billing.returnToDraft': 'إرجاع مستند صادر لمسودة',
  'billing.creditNoteApprove': 'اعتماد الإشعار الدائن',
  'billing.paymentRequestApprove': 'اعتماد طلبات الدفع',
  'billing.staffAnonymize': 'إخفاء هوية موظف',
  'billing.ledgerHealth': 'صحة الدفتر',
  'billing.paylinkForceClose': 'إنهاء يدوي لرابط دفع عالق',
  'settings.backup': 'النسخ الاحتياطي',
  'system.jobs': 'تشغيل الجوبز يدويًا',
  'subscriptions.admin': 'إدارة الحصص المتقدمة',
  'reports.executive': 'التقارير التنفيذية',
  'billing.notes': 'ملاحظات الفاتورة',
  'chatter.read': 'قراءة الشاتر',
  'chatter.post': 'الكتابة في الشاتر',
  'billing.review': 'مراجعة الفواتير',
  'billing.periodClose': 'إقفال الفترات',
  'billing.readLedger': 'قراءة القيود',
  'billing.revenueAggregate': 'أرقام الإيرادات المجمعة',
  'payroll.read': 'قراءة المرتبات',
  'payroll.manage': 'إدارة المرتبات',
  'adSpend.read': 'قراءة الصرف الإعلاني',
  'adSpend.manage': 'إدارة الصرف الإعلاني',
  'reports.read': 'قراءة التقارير',
  'tasks.read': 'قراءة المهام',
  'tasks.write': 'إدارة المهام',
  'settings.manage': 'إعدادات النظام',
  'imports.manage': 'الاستيراد',
  'imports.oldChats.manage': 'أرشيف المحادثات القديمة',
  'export.full': 'تصدير البيانات كاملة',
  'export.aggregate': 'تصدير الأرقام المجمعة',
  'users.manage': 'المستخدمين والصلاحيات',
  'system.health': 'صحة السيستم',
  'account.self': 'حسابي',
};

/** القسم اللي الصلاحية بتتحكم فيه — بيجمّع الأعمدة في شاشة الصلاحيات. */
export const PERMISSION_AREA: Record<Permission, string> = {
  'families.read': 'الأسر',
  'families.write': 'الأسر',
  'families.phones.read': 'الأسر',
  'families.merge': 'الأسر',
  'families.anonymize': 'الأسر',
  'referrals.approveReward': 'أخرى',
  'teachers.read': 'المدرسين',
  'teachers.hours.read': 'المدرسين',
  'teachers.write': 'المدرسين',
  'teachers.availability.write': 'المدرسين',
  'trials.read': 'التجارب',
  'trials.write': 'التجارب',
  'trials.report': 'التجارب',
  'subscriptions.read': 'الاشتراكات والحضور',
  'subscriptions.write': 'الاشتراكات والحضور',
  'subscriptions.attendance': 'الاشتراكات والحضور',
  'subscriptions.aggregate': 'الاشتراكات والحضور',
  'teacherReports.read': 'المدرسين',
  'progressReports.read': 'تقارير التقدم',
  'progressReports.write': 'تقارير التقدم',
  'progressReports.review': 'تقارير التقدم',
  'progressReports.approve': 'تقارير التقدم',
  'consents.read': 'موافقات الآراء',
  'consents.record': 'موافقات الآراء',
  'broadcasts.draft': 'الإرسال لشريحة',
  'broadcasts.approve': 'الإرسال لشريحة',
  'billing.read': 'الفواتير والحسابات',
  'billing.recordPayment': 'الفواتير والحسابات',
  'billing.voidInvoice': 'الفواتير والحسابات',
  'billing.returnToDraft': 'الفواتير والحسابات',
  'billing.creditNoteApprove': 'الفواتير والحسابات',
  'billing.paymentRequestApprove': 'الفواتير والحسابات',
  'billing.staffAnonymize': 'الفواتير والحسابات',
  'billing.ledgerHealth': 'الفواتير والحسابات',
  'billing.paylinkForceClose': 'الفواتير والحسابات',
  'settings.backup': 'الإعدادات',
  'system.jobs': 'النظام',
  'subscriptions.admin': 'الاشتراكات والحضور',
  'reports.executive': 'التقارير',
  'billing.notes': 'الفواتير والحسابات',
  'chatter.read': 'الشارتر',
  'chatter.post': 'الشارتر',
  'billing.review': 'الفواتير والحسابات',
  'billing.periodClose': 'الفواتير والحسابات',
  'billing.readLedger': 'الفواتير والحسابات',
  'billing.revenueAggregate': 'الفواتير والحسابات',
  'payroll.read': 'المرتبات',
  'payroll.manage': 'المرتبات',
  'adSpend.read': 'الصرف الإعلاني',
  'adSpend.manage': 'الصرف الإعلاني',
  'reports.read': 'التقارير',
  'tasks.read': 'المهام',
  'tasks.write': 'المهام',
  'settings.manage': 'الإعدادات والاستيراد',
  'imports.manage': 'أخرى',
  'imports.oldChats.manage': 'أخرى',
  'export.full': 'أخرى',
  'export.aggregate': 'أخرى',
  'users.manage': 'المستخدمين والصلاحيات',
  'system.health': 'تشغيل السيستم',
  'account.self': 'الحساب',
};

export const permissionLabel = (p: Permission): string => PERMISSION_LABELS[p] ?? p;

/**
 * مفاتيح مقفولة بسياسة ثابتة في السيرفر (تدقيق 6 ديسمبر): كل مسار حقيقي تحت المفتاح بيفحص الدور
 * فحص ثابت أضيق من المصفوفة، فأي تعديل من شاشة الصلاحيات ملوش أثر عليها. الشاشة بتعرضها مقفولة
 * وممنوع تعديلها، والسطر بيقول مين اللي قافلها. القفل ده توثيق للسيرفر زي ما هو، مش قرار جديد.
 */
export const PERMISSION_LOCKS: Partial<Record<Permission, string>> = {
  'tasks.write': 'الكتابة للمالك والإدارة بس.',
  'imports.manage': 'الاستيراد للمالك والإدارة بس.',
  'imports.oldChats.manage': 'الأرشيف القديم للمالك بس.',
  'billing.voidInvoice': 'الإلغاء والإرجاع للمالك والإدارة بس، ببوابة مالية ثابتة',
  'export.full': 'التصدير الكامل للمالك والإدارة بس، ببوابة مالية ثابتة',
};

/**
 * مفاتيح نصف-مقيدة (تدقيق 6 ديسمبر): المنح من الشاشة ليه أثر على بعض المسارات، بس مسارات تانية تحت نفس
 * المفتاح مقفولة بفحص دور ثابت في السيرفر. السطر بيقول بالظبط إيه اللي بيمشي بالمنح وإيه اللي لسه مقفول.
 */
export const PERMISSION_WARNINGS: Partial<Record<Permission, string>> = {
  'settings.manage': 'بيمشي بالمنح: الإعدادات العامة والتسميات وملف الأكاديمية. مش متاح دلوقتي: ربط جوجل درايف وميتا والبريد والمحادثات وروابط الدفع (للمالك بس)، وتشغيل النسخ الاحتياطي (للمالك والإدارة)، ومفاتيح إعدادات محددة (للمالك بس)',
  'system.health': 'بيمشي بالمنح: فحص الصحة وفحص الكاش. مش متاح دلوقتي: تشغيل المهام المجدولة يدويًا (للمالك بس)، وقراءة الأحداث الميتة وإعادة جدولتها (للمالك والإدارة)، وتقرير صحة السيستم (للمالك والإدارة)',
  'adSpend.manage': 'بيمشي بالمنح: تسجيل الصرف اليدوي واستيراد CSV على ميتا. مش متاح دلوقتي: حسابات الصرف اليدوية والتسجيل فيها (للمالك بس)',
  'adSpend.read': 'بيمشي بالمنح: قراءة الصرف على ميتا. مش متاح دلوقتي: حسابات الصرف اليدوية (للمالك والإدارة) وتقرير القرار (للمالك والإدارة)',
  'billing.read': 'بيمشي بالمنح: قراءة الفواتير والحسابات. مش متاح دلوقتي: تقرير القرار (للمالك والإدارة)، ودليل الحسابات وأسعار الصرف (للمالك والمحاسب)',
  'billing.recordPayment': 'بيمشي بالمنح: تسجيل المدفوعات وتسويتها. مش متاح دلوقتي: الأسعار والمسودات والمصاريف والإشعارات الدائنة والمرتجعات (للمالك والإدارة)، وإقفال الفترات وإعدادات الدفتر (للمالك بس)، ودليل الحسابات وأسعار الصرف (للمالك والمحاسب)',
  'subscriptions.write': 'بيمشي بالمنح: تعديل الاشتراكات. مش متاح دلوقتي: تجاوز سعة المجموعة (للمالك والإدارة)',
  'payroll.manage': 'بيمشي بالمنح: إضافة أجور المدرسين. مش متاح دلوقتي: مرتبات العاملين والمرتبات إنشاءً وتعديلًا وإلغاءً وصرفًا (للمالك والإدارة)، واعتماد مرتب العامل وعكسه للمالك بس',
  'payroll.read': 'بيمشي بالمنح: قراءة أجور المدرسين حسب النطاق. مش متاح دلوقتي: كشوف المرتبات والعاملين وتقرير الفترة (للمالك والإدارة والمحاسب قراءةً بس)، وشاشة «مرتبي» (للمدرس نفسه بس)',
  'reports.read': 'بيمشي بالمنح: لوحات الأرقام والتقارير. مش متاح دلوقتي: تقرير القرار (للمالك والإدارة)',
  'users.manage': 'بيمشي بالمنح: إدارة المستخدمين. مش متاح دلوقتي: شاشة صلاحيات الأدوار نفسها ومعاينة بوابة الأهل (للمالك بس)',
  'tasks.read': 'بيمشي بالمنح: قراءة المهام حسب النطاق. مش متاح دلوقتي: بعض القراءات المجمعة (للمالك والإدارة)',
};

/**
 * مفاتيح معلنة في العقد بس لسه مش مستخدمة: السيرفر مش بيقرأها على أي مسار فعلي (تدقيق 6 ديسمبر: 49 مدخل،
 * 47 مقروء فعلًا). بتفضل معلنة لأن الميزة جاية (billing.periodClose قرار 5 ديسمبر)، والشاشة بتعرضهم
 * في سطر معلومات بس، مش كصلاحيات قابلة للتعديل.
 */
export const PERMISSIONS_NO_EFFECT: readonly Permission[] = ['billing.periodClose', 'export.aggregate'];

/**
 * سبب «مش فعّال» لكل مفتاح من اللي فوق — الشاشة بتعرضه مع المفتاح بدل ما تخفيه أو تعرضه كأنه شغّال
 * (قرار 7 ديسمبر 2026 بعد عيب Q53 المتكرر: مفتاح ظاهر في المصفوفة والسيرفر بيرفضه).
 */
export const PERMISSION_NO_EFFECT_REASON: Partial<Record<Permission, string>> = {
  'billing.periodClose': 'إقفال وفتح الشهر للمالك بس — الصلاحية دي مش بتفتح الإقفال لدور تاني.',
  'export.aggregate': 'الصلاحية دي مش مربوطة بأي إجراء في النظام — التصدير بيتحقق من صلاحية التصدير الكامل.',
};

/** النطاق الممنوح للدور، أو null لو ممنوع. */
export function scopeFor(role: Role, permission: Permission): Scope | null {
  return ROLE_GRANTS[role][permission] ?? null;
}
