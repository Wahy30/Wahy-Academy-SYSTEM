// ٩ ديسمبر ٢٠٢٦ (طلب الأب): كود قصير مقروء جانب البصمة. البصمة تفضل هي اللي السيرفر بيدور بيها،
// والكود طريقة عرض ومرجع للشخص اللي هيسجّل العملية. الأبجدية واحدة في المكانين (كود استعادة كلمة السر
// وكود الموافقة) عشان ما يبقاش فيه نسختين بيتفرّقوا بعدين.
import { randomFromAlphabet } from './crypto';

/** أبجدية الأكواد القصيرة: من غير محارف متشابهة (0/O و 1/I/L). */
export const SHORT_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const SHORT_CODE_LENGTH = 8;
export const SHORT_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;

export const shortCode = (length: number = SHORT_CODE_LENGTH): string => randomFromAlphabet(SHORT_CODE_ALPHABET, length);

/** بيتقبل بحروف كبيرة أو صغيرة، والمسافات حواليه بتتشال — الكود بيتقرا من شاشة وبيتكتب بإيد. */
export const isShortCode = (value: string): boolean => SHORT_CODE_PATTERN.test(value.trim().toUpperCase());
