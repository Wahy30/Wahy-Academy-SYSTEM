// تطبيع الأرقام لـ E.164 + القيم الافتراضية من كود الرقم (CLAUDE.md §٧ قاعدة ٣).
// من غير أي مكتبة: السوق المستهدف أمريكا (+1)، فالمنطق هنا لـ NANP + كود الدولة لأي رقم تاني.
// مفيش log لأي رقم هنا ولا في أي حتة.

import type { ApiErrorReason } from '../contracts/api';
import { stripBidi } from './text';
/** سبب منظّم اختياري: لما الحالة ليها نص عربي مخصّص في REASON_TEXT. */
export class PhoneError extends Error { constructor(message: string, readonly reason?: ApiErrorReason) { super(message); } }

/** أكواد دول بتستخدم 0 كـ trunk prefix محليًا (مصر، بريطانيا، السعودية، الإمارات). */
const TRUNK_ZERO_CODES = ['20', '44', '966', '971'];

/**
 * `+1 (212) 555-0100` و `1212-555-0100` و `212.555.0100` و `0012125550100` ← `+12125550100`.
 * - بادئة `+` أو `00` ← رقم دولي زي ما هو.
 * - من غير بادئة: ١٠ أرقام (area code مبيبدأش بـ 0/1) أو ١١ رقم بيبدأ بـ 1 ← أمريكا الشمالية (+1).
 * - موبايل مصري محلي 01[0125] (١١ رقم) ← +20 من غير صفر البداية.
 * - غير كده ← مرفوض («اكتب الرقم بكود الدولة») — منخمنش دولة.
 */
export function normalizePhone(input: unknown): string {
  if (typeof input !== 'string' && typeof input !== 'number') throw new PhoneError('phone required');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  // Accept fullwidth decimal digits too; preserve strict country-code and character validation.
  const raw = stripBidi(String(input)).trim().replace(/[\u0660-\u0669\u06f0-\u06f9\uff10-\uff19]/g, (digit) => String(digit.charCodeAt(0) - (digit.charCodeAt(0) >= 0xff10 ? 0xff10 : digit.charCodeAt(0) >= 0x06f0 ? 0x06f0 : 0x0660)));
  if (!raw) throw new PhoneError('phone required');
  if (/[^\d\s+().\-\/]/.test(raw)) throw new PhoneError('phone has invalid characters');
  const plus = raw.startsWith('+');
  if (raw.indexOf('+', 1) !== -1) throw new PhoneError('phone has invalid characters');
  let digits = raw.replace(/\D/g, '');
  let intl = plus;
  if (!plus && digits.startsWith('00')) {
    digits = digits.slice(2);
    intl = true;
  }
  if (!intl) {
    // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
    if (/^01[0125]\d{8}$/.test(digits)) digits = '20' + digits.slice(1);
    else if (digits.length === 10 && /^[2-9]/.test(digits)) digits = '1' + digits;
    else if (!(digits.length === 11 && digits.startsWith('1'))) throw new PhoneError('write the number with its country code', 'phone_missing_country_code');
  }
  // صفر الـ trunk بعد كود الدولة (+20 0 10… / +44 0 7…) بيتشال عشان ميبقاش رقمين مختلفين لنفس الخط.
  // للدول اللي في الجدول وبتستخدم trunk 0 بس (إيطاليا مثلًا الصفر جزء من الرقم).
  const trunk = TRUNK_ZERO_CODES.find((c) => digits.startsWith(c + '0'));
  if (trunk) digits = trunk + digits.slice(trunk.length + 1);
  if (!/^[1-9]\d{6,14}$/.test(digits)) throw new PhoneError('invalid phone number');
  // proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
  if (digits.startsWith('20') && (digits.startsWith('201') || digits.length === 12) && !/^201[0125]\d{8}$/.test(digits)) throw new PhoneError('invalid Egyptian mobile number');
  if (digits.startsWith('1')) {
    // NANP: 1 + NXX + NXX + XXXX (N = 2-9)
    if (!/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)) throw new PhoneError('invalid North American number');
  }
  return '+' + digits;
}

// ---------- القيم الافتراضية (timezone_source = auto) ----------

/** أكواد +1 برّا أمريكا (كندا والكاريبي) ← out_of_market. */
const CANADA = '204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 387 403 416 418 428 431 437 438 450 460 468 474 506 514 519 548 579 581 584 587 600 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 867 873 879 902 905';
const CARIBBEAN = '242 246 264 268 284 345 441 473 649 658 664 721 758 767 784 809 829 849 868 869 876';
/**
 * أقاليم أمريكية (بورتوريكو، جزر العذراء، جوام، ماريانا، ساموا).
 * TODO(سؤال للمالك): جوه السوق ولا برّاه؟ لحد القرار ← برّا السوق (السوق = الولايات).
 */
const US_TERRITORIES: Record<string, string> = {
  '787': 'America/Puerto_Rico',
  '939': 'America/Puerto_Rico',
  '340': 'America/St_Thomas',
  '671': 'Pacific/Guam',
  '670': 'Pacific/Saipan',
  '684': 'Pacific/Pago_Pago',
};

/**
 * area code ← المنطقة الزمنية، للأكواد اللي الولاية/المنطقة كلها فيها منطقة زمنية واحدة بس.
 * الأكواد اللي بتعدي حدود منطقتين (مثلًا 850 فلوريدا، 812 إنديانا، 270 كنتاكي، 906 ميشيجان، 308 نبراسكا،
 * 605 داكوتا، 208 أيداهو، 931 تينيسي) مش هنا عن قصد ← timezone = NULL والموظف بيحددها (CLAUDE.md §٧).
 */
const ZONES: Record<string, string> = {
  'America/New_York':
    '203 475 860 959 302 202 771 239 305 321 324 352 386 407 561 645 656 689 727 728 754 772 786 813 863 904 941 954 ' +
    '229 404 470 478 678 706 762 770 912 943 502 606 859 207 227 240 301 410 443 667 339 351 413 508 617 774 781 857 978 ' +
    '603 201 551 609 640 732 848 856 862 908 973 212 315 332 347 363 516 518 585 607 624 631 646 680 716 718 838 845 914 917 929 934 ' +
    '252 336 472 704 743 828 910 919 980 984 216 220 234 283 326 330 380 419 436 440 513 567 614 740 937 ' +
    '215 223 267 272 412 445 484 570 582 610 717 724 814 835 878 401 803 839 843 854 864 423 865 802 ' +
    '276 434 540 571 686 703 757 804 826 948 304 681',
  'America/Detroit': '231 248 269 313 517 586 616 679 734 810 947 989',
  'America/Indiana/Indianapolis': '260 317 463 574 765',
  'America/Chicago':
    '219 205 251 256 334 659 938 327 479 501 870 217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 861 872 ' +
    '319 515 563 641 712 316 620 785 913 225 318 337 504 985 218 320 507 612 651 763 952 228 601 662 769 ' +
    '235 314 417 557 573 636 660 816 975 402 531 701 405 539 572 580 918 615 629 731 901 ' +
    '210 214 254 281 325 346 361 409 430 432 469 512 682 713 726 737 806 817 830 832 903 936 940 945 956 972 979 ' +
    '262 274 353 414 534 608 715 920',
  'America/Denver': '303 719 720 970 983 406 505 575 385 435 801 307 915',
  'America/Phoenix': '480 520 602 623 928',
  'America/Los_Angeles':
    '209 213 279 310 323 341 350 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 747 760 805 818 820 831 840 858 909 916 925 949 951 ' +
    '702 725 775 458 503 541 971 206 253 360 425 509 564',
  'America/Anchorage': '907',
  'Pacific/Honolulu': '808',
};

/**
 * المرحلة ٤ (Q45): كندا كسوق — بيتفعل من الإعدادات (crm_sales.market_canada). نفس قاعدة أمريكا:
 * أكواد بتعدي حدود منطقتين (807، 709، 867) أو مش جغرافية (600) مش هنا ← timezone = NULL والموظف بيحددها.
 */
const CA_ZONES: Record<string, string> = {
  'America/Toronto': '226 249 289 343 365 382 416 437 519 548 613 647 683 705 742 753 905 263 354 367 418 438 450 468 514 579 581 819 873',
  'America/Winnipeg': '204 431 584',
  'America/Regina': '306 474 639',
  'America/Edmonton': '368 403 587 780 825',
  'America/Vancouver': '236 250 257 604 672 778',
  'America/Halifax': '782 902',
  'America/Moncton': '428 506',
};

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const CANADA_SET = set(CANADA);
const CARIBBEAN_SET = set(CARIBBEAN);
const ZONE_BY_CODE = new Map<string, string>();
for (const [zone, codes] of Object.entries(ZONES)) for (const c of set(codes)) ZONE_BY_CODE.set(c, zone);
const CA_ZONE_BY_CODE = new Map<string, string>();
for (const [zone, codes] of Object.entries(CA_ZONES)) for (const c of set(codes)) CA_ZONE_BY_CODE.set(c, zone);

/** كام كود دولة شائع برّا أمريكا الشمالية — للعرض بس (الدولة). */
const COUNTRY_PREFIX: [string, string, string | null][] = [
  ['20', 'EG', 'Africa/Cairo'],
  ['44', 'GB', 'Europe/London'],
  ['966', 'SA', 'Asia/Riyadh'],
  ['971', 'AE', 'Asia/Dubai'],
  ['965', 'KW', 'Asia/Kuwait'],
  ['974', 'QA', 'Asia/Qatar'],
];

export interface PhoneDefaults {
  /** ISO-3166 alpha-2 لو معروف. */
  country: string | null;
  /** IANA أو null (= الموظف لازم يحددها). */
  timezone: string | null;
  outOfMarket: boolean;
}

export interface MarketOptions {
  /** كندا جوه السوق (إعداد crm_sales.market_canada). الافتراضي لأ. */
  canada?: boolean;
}

/** القيم الافتراضية من رقم E.164 (لازم يكون متطبع). */
export function phoneDefaults(e164: string, market: MarketOptions = {}): PhoneDefaults {
  const d = e164.replace(/^\+/, '');
  if (d.startsWith('1') && d.length === 11) {
    const area = d.slice(1, 4);
    if (CANADA_SET.has(area)) return market.canada ? { country: 'CA', timezone: CA_ZONE_BY_CODE.get(area) ?? null, outOfMarket: false } : { country: 'CA', timezone: null, outOfMarket: true };
    if (CARIBBEAN_SET.has(area)) return { country: null, timezone: null, outOfMarket: true };
    if (US_TERRITORIES[area]) return { country: 'US', timezone: US_TERRITORIES[area]!, outOfMarket: true };
    return { country: 'US', timezone: ZONE_BY_CODE.get(area) ?? null, outOfMarket: false };
  }
  const hit = COUNTRY_PREFIX.find(([p]) => d.startsWith(p));
  return { country: hit?.[1] ?? null, timezone: hit?.[2] ?? null, outOfMarket: true };
}

/** للاختبارات: مفيش area code متكرر بين منطقتين. */
export const _zoneTableSize = () => ZONE_BY_CODE.size;
/** للاختبارات: كل كود في جدول كندا موجود في قائمة أكواد كندا. */
export const _canadaZoneCodes = () => [...CA_ZONE_BY_CODE.keys()].filter((c) => !CANADA_SET.has(c));
