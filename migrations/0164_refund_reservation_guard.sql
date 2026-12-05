-- حارس على مستوى القاعدة (قرار أحمد 5 ديسمبر 2026): الرصيد المتاح للأسرة ممنوع يبقى سالب.
-- السبب المقاس على ستيدج: نفس الدفعة اتخذت لها موافقة استرداد مرتين (فترق 22 ثانية، مفتاح idempotency مختلف)،
-- والاسترداد خد واحدة منهم، والتانية فضلت «محجوزة» على لوت رصيده صفر ← available = 0 − 6000 = −6000
-- (وأسرة تانية: 0 − 200,000).
-- ملاحظة سكيما: credit_balance_lots ڤيو مش جدول، فمينفعش عليه CHECK ولا trigger (SQLite بيدعم INSTEAD OF بس)،
-- والرصيد نفسه محسوب من credit_ledger. فالحارس هنا على مسار الحجز: مجموع المحجوز على أي لوت ممنوع يعدي رصيد اللوت. ده بالظبط اللي كان بيطلّع الرقم السالب.
-- ملاحظة: مفيش تريجر «موافقة حيّة مكررة» — التكرار الشرعي (موافقة ملغية/متصرفة ثم موافقة جديدة)
-- مسار مستخدم في النظام وتستاته، والحارس اللي فوق كفاية لمنع السالب.
CREATE TRIGGER IF NOT EXISTS trg_refund_approval_reservation_within_balance
BEFORE INSERT ON refund_approvals
WHEN NEW.credit_lot_id IS NOT NULL AND (
  COALESCE((SELECT SUM(a.amount) FROM refund_approvals a
             WHERE a.credit_lot_id = NEW.credit_lot_id
               AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.approval_id = a.id)
               AND NOT EXISTS (SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id = a.id)), 0) + NEW.amount
) > COALESCE((SELECT l.balance FROM credit_balance_lots l WHERE l.id = NEW.credit_lot_id), 0)
BEGIN
  SELECT RAISE(ABORT, 'credit_reserved_exceeds_balance');
END;
