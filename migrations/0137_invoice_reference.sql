-- أحمد (رِلي المنسق 6:54 م): الرجوع لمسودة لازم يحافظ على نفس رقم الفاتورة في كل مكان (شكل أودو)، مش رقم جديد للمسودة البديلة. الشكل المتفق عليه (موافقة المنسق 6:55 م): عمود مرجع مخزّن على الفواتير والمسودات، المسودة البديلة والفاتورة المعاد إصدارها بتوارث مرجع أول فاتورة في السلسلة، وكل الشاشات بتقرأ نفس العمود — مفيش حساب وقت العرض.
-- التعبئة بتحفظ السلوك الحالي بالظبط: الفواتير القديمة بتاخد نفس قاعدة «أول فاتورة مؤكدة في سلسلة الجذر» (منطق 2cb5975 متجمد في العمود)، والمسودات البديلة الموجودة بتوارث مرجع سلسلتها؛ المسودات الجديدة تمامًا بتفضل NULL وبتعرض مرجعها المشتق من معرفها زي النهارده.
ALTER TABLE invoices ADD COLUMN reference TEXT;
ALTER TABLE invoice_drafts ADD COLUMN reference TEXT;
UPDATE invoices SET reference='INV-'||SUBSTR(COALESCE((
  SELECT c2.invoice_id FROM invoice_draft_history c2 JOIN invoice_drafts d2 ON d2.id=c2.draft_id
   WHERE c2.status='confirmed' AND d2.root_id=(
     SELECT d3.root_id FROM invoice_drafts d3 JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed' WHERE h3.invoice_id=invoices.id)
   ORDER BY c2.created_at ASC, c2.id ASC LIMIT 1), invoices.id), -8)
WHERE reference IS NULL;
UPDATE invoice_drafts SET reference='INV-'||SUBSTR((
  SELECT c2.invoice_id FROM invoice_draft_history c2 JOIN invoice_drafts d2 ON d2.id=c2.draft_id
   WHERE c2.status='confirmed' AND d2.root_id=invoice_drafts.root_id ORDER BY c2.created_at ASC, c2.id ASC LIMIT 1), -8)
WHERE reference IS NULL
  AND EXISTS (SELECT 1 FROM invoice_draft_history c3 JOIN invoice_drafts d3 ON d3.id=c3.draft_id WHERE c3.status='confirmed' AND d3.root_id=invoice_drafts.root_id);
-- أي مسودة سلسلتها اترحّلت قبل كده بتوارث المرجع (معادل posted_before) — فمفيش مسودة في سلسلة مرحّلة تولّد رقم جديد عند الإصدار. المسودات القديمة المتجاوزة في سلسلة عادية بتاخد نفس المرجع وده غير مؤثر: القايمة بتعرض المسودات الحية بس، والإصدار ممكن من مسودة حية بس، والمسودة الحية في سلسلة مرحّلة هي البديلة بتعريفها.
