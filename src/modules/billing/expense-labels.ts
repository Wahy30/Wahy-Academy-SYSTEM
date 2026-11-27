// P01: fixed non-personal expense metadata. Mirrors migration 0055.
import { invalid,isId } from './validation';
import type { ExpenseFacts } from './expenses';
export const EXPENSE_PAYEES=['software_provider','advertising_platform','marketing_provider','training_provider','telecom_provider','financial_provider','government_entity','operational_supplier','charity_organization'] as const;
export const EXPENSE_DESCRIPTIONS=['software_subscription','hosting_service','advertising_cost','content_production','design_service','training_cost','communication_cost','transaction_fees','tax_payment','equipment_purchase','operational_service','charitable_expense'] as const;
export const INTERNAL_RECEIPT='internal_receipt';
const has=(values:readonly string[],value:string)=>values.includes(value);
const ownReceipt=(id:string)=>'receipt_'+id;
export function safeExpenseMetadata(f:ExpenseFacts,id:string):Pick<ExpenseFacts,'payee_label'|'description'|'receipt_ref'>{
 return {payee_label:has(EXPENSE_PAYEES,f.payee_label)?f.payee_label:'legacy_payee',description:has(EXPENSE_DESCRIPTIONS,f.description)?f.description:'legacy_description',receipt_ref:isId(id)&&f.receipt_ref===ownReceipt(id)?f.receipt_ref:null};
}
/** The caller can request an opaque internal reference, not supply its content. */
export function newExpenseFacts(f:ExpenseFacts,id:string,allowCanonical=false):ExpenseFacts{
 if(!has(EXPENSE_PAYEES,f.payee_label)||!has(EXPENSE_DESCRIPTIONS,f.description))return invalid('explicit approved expense labels required');
 if(f.receipt_ref!==null&&f.receipt_ref!==INTERNAL_RECEIPT&&!(allowCanonical&&isId(id)&&f.receipt_ref===ownReceipt(id)))return invalid('receipt reference must be internal');
 return {...f,receipt_ref:f.receipt_ref===null?null:ownReceipt(id)};
}
export function normalizeExpenseReceipt(f:ExpenseFacts,id:string):ExpenseFacts{return f.receipt_ref===INTERNAL_RECEIPT?{...f,receipt_ref:ownReceipt(id)}:f;}
