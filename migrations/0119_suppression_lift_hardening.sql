-- تشديدات المراجعة (م112): تمييز سبب الكبت (منع عادي vs إخفاء هوية) وتسجيل مين رفع الكبت.
-- الافتراضي الأأمن لحد قرار المالك: كبت ناتج عن إخفاء هوية ميترفعش من كارت غير كارت الشخص.
ALTER TABLE opt_out_suppression ADD COLUMN reason TEXT NOT NULL DEFAULT 'opt_out';
ALTER TABLE opt_out_suppression ADD COLUMN lifted_by TEXT;
