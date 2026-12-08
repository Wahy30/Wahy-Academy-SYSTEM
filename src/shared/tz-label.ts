// اسم المدينة بالعربي لمنطقة IANA — عشان رسالة فرق التوقيت تقول «نيويورك» و«القاهرة» مش `America/New_York`.
// أي منطقة مش في القايمة بترجع زي ما هي (اسمها الإنجليزي أوضح من نص فاضي).
const LABELS: Record<string, string> = {
  'Africa/Cairo': 'القاهرة', 'Africa/Alexandria': 'الإسكندرية', 'Africa/Khartoum': 'الخرطوم', 'Africa/Casablanca': 'الدار البيضاء',
  'Africa/Tunis': 'تونس', 'Africa/Algiers': 'الجزائر', 'Africa/Tripoli': 'طرابلس',
  'Asia/Riyadh': 'الرياض', 'Asia/Jeddah': 'جدة', 'Asia/Dubai': 'دبي', 'Asia/Kuwait': 'الكويت', 'Asia/Qatar': 'الدوحة',
  'Asia/Amman': 'عمّان', 'Asia/Beirut': 'بيروت', 'Asia/Baghdad': 'بغداد', 'Asia/Damascus': 'دمشق', 'Asia/Aden': 'عدن',
  'Asia/Karachi': 'كراتشي', 'Asia/Kolkata': 'كالكوتا', 'Asia/Dhaka': 'دكا', 'Asia/Jakarta': 'جاكرتا',
  'Asia/Kuala_Lumpur': 'كوالالمبور', 'Asia/Istanbul': 'إسطنبول',
  'Europe/London': 'لندن', 'Europe/Paris': 'باريس', 'Europe/Berlin': 'برلين', 'Europe/Amsterdam': 'أمستردام',
  'Europe/Stockholm': 'ستوكهولم', 'Europe/Rome': 'روما', 'Europe/Madrid': 'مدريد', 'Europe/Moscow': 'موسكو',
  'America/New_York': 'نيويورك', 'America/Chicago': 'شيكاغو', 'America/Denver': 'دنفر', 'America/Los_Angeles': 'لوس أنجلوس',
  'America/Toronto': 'تورونتو', 'America/Vancouver': 'فانكوفر', 'America/Sao_Paulo': 'ساو باولو',
  'Australia/Sydney': 'سيدني', 'Australia/Melbourne': 'ملبورن', 'UTC': 'جرينتش',
};

export const zoneLabel = (tz: string): string => LABELS[tz] ?? tz;
