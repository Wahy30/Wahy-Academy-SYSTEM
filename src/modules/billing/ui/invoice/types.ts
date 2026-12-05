import type { Currency } from '../../../../contracts/types';
import type { SiblingPolicy } from '../../../../shared/sibling-discount';
export type Discount={mode:'amount'|'bps';value:number};
export type Policy={actor_role:'owner'|'admin';cap_bps:number;standard_cap_bps:number;sibling?:SiblingPolicy;payment_terms_days?:number}; // شروط الدفع من الإعدادات: الاستحقاق = تاريخ الفاتورة + الأيام
export type Reason='correction'|'duplicate'|'service_cancelled'|'other';
export type LineInput={subscription_id:string;currency:Currency;amount:number;discount:Discount};
export type DraftInput={family_id:string;period_start:string;period_end:string;due_date:string;invoice_date?:string;currency:Currency;discount:Discount;lines:LineInput[]};
export type LineFacts={subscription_id:string;currency:Currency;amount:number;discount_mode:Discount['mode'];discount_value:number;line_discount:number;invoice_discount:number};
export type Facts=Omit<DraftInput,'lines'|'discount'>&{subtotal:number;discount_mode:Discount['mode'];discount_value:number;invoice_discount:number;discount_total:number;total:number;cap_bps:number;lines:LineFacts[]};
export type DraftView=Facts&{id:string;status:'draft'|'superseded'|'cancelled'|'confirmed'|'voided'|'returned';version:number;invoice_id:string|null;standard_cap_bps:number|null;owner_override:0|1|null;reference?:string|null;origin_invoice_id?:string|null;recomputed_mismatch?:boolean};
export type FamilyChoice={id:string;name:string|null};
export type InvoiceSubscription={id:string;childName:string|null;packageName:string|null;packageKey?:string|null;currency:Currency|null;agreedAmount:number|null;start:string;end:string|null};
export type FamilyData={family:FamilyChoice;subscriptions:InvoiceSubscription[];limitReached:boolean};
export type LineEdit={amount:string;source:'subscription'|'manual';discountMode:Discount['mode'];discountValue:string;auto?:boolean};
