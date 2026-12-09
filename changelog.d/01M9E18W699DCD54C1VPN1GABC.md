---
type: fix
area: subscriptions
---
**أهلية الأسرة للحجز بقت شرط حقيقي:** `eligibleFamily` بقت بتسأل عن أطفال مسجلين وعن وقف التواصل، مش بس حذف/دمج/تجهيل/مرحلة. والسيرفر (`checkPlan`) بقى يرفض الحجز لأسرة طلبت وقف التواصل (`family_contact_stopped`) — كان بيعدّي. وكل سبب بقى ليه رسالته (`family_not_eligible` · `family_contact_stopped` · `family_no_children`) بدل رسالة واحدة بتقول سببين مش متفحصين.
