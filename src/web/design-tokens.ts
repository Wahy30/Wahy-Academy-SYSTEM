/** مرآة JS لقيم الألوان في src/web/tokens.css.
 *  الكانفس (صورة الفاتورة و PDF) مش بيقبل var()، فبياخد القيم من هنا.
 *  ممنوع حد يكتب لون هنا بإيده: test/design-tokens-mirror.test.tsx بيفشل لو أي قيمة اختلفت عن tokens.css.
 *  عشان تضيف توكن: ضيفه في tokens.css الأول، وبعدين شيله من الملف ده. */
export const TOKENS = {
  canvas: '#f8fafc', // --c-canvas
  surface: '#ffffff', // --c-surface
  tray: '#f1f5f9', // --c-tray
  border: '#e2e8f0', // --c-border
  borderInput: '#cbd5e1', // --c-border-input
  textStrong: '#0f172a', // --c-text-strong
  text: '#1e293b', // --c-text
  muted: '#64748b', // --c-muted
  hint: '#475569', // --c-hint
  ghost: '#475569', // --c-ghost
  primary: '#0f5c4b', // --c-primary
  primaryDark: '#004335', // --c-primary-dark
  primaryHover: '#0b4639', // --c-primary-hover
  primaryActive: '#08362c', // --c-primary-active
  onPrimary: '#ffffff', // --c-on-primary
  nav: '#0d2f28', // --c-nav
  gold: '#7d5700', // --c-gold
  goldContainer: '#fcc666', // --c-gold-container
  goldOnContainer: '#755100', // --c-gold-on-container
  goldSoft: '#ffdeaa', // --c-gold-soft
  goldLine: '#f3be5f', // --c-gold-line
  goldInk: '#271900', // --c-gold-ink
  paidText: '#065f46', // --c-paid-text
  paidFg: '#10b981', // --c-paid-fg
  paidBg: '#ecfdf5', // --c-paid-bg
  paidBorder: '#a7f3d0', // --c-paid-border
  pendingText: '#92400e', // --c-pending-text
  pendingFg: '#f59e0b', // --c-pending-fg
  pendingBg: '#fffbeb', // --c-pending-bg
  pendingBorder: '#fde68a', // --c-pending-border
  criticalText: '#991b1b', // --c-critical-text
  criticalFg: '#ef4444', // --c-critical-fg
  criticalBg: '#fef2f2', // --c-critical-bg
  criticalBorder: '#fecaca', // --c-critical-border
  infoText: '#1e40af', // --c-info-text
  infoFg: '#3b82f6', // --c-info-fg
  infoBg: '#eff6ff', // --c-info-bg
  infoBorder: '#bfdbfe', // --c-info-border
  error: '#ba1a1a', // --c-error
  errorContainer: '#ffdad6', // --c-error-container
  shadow2: 'rgba(15, 23, 42, 0.08)', // --c-shadow-2
  shadow1: 'rgba(15, 23, 42, 0.06)', // --c-shadow-1
  scrim: 'rgba(13, 47, 40, 0.35)', // --c-scrim
  printBrand: '#004335', // --c-print-brand
  printInkStrong: '#172B26', // --c-print-ink-strong
  printInk: '#374151', // --c-print-ink
  printLabel: '#5A6B66', // --c-print-label
  printPaper: '#FFFFFF', // --c-print-paper
  printNoteBg: '#F3F4F6', // --c-print-note-bg
  printPaidBg: '#E6F3EE', // --c-print-paid-bg
  printAlert: '#B42318', // --c-print-alert
  printGoldInk: '#F1D9A0', // --c-print-gold-ink
  printHairline: '#E3E8E6', // --c-print-hairline
  printRule: '#B8892F', // --c-print-rule
  wahyPrimary: '#004335', // --wahy-primary
  wahyContainer: '#0f5c4b', // --wahy-container
  wahyGold: '#7d5700', // --wahy-gold
  wahyGoldLight: '#ffdeaa', // --wahy-gold-light
  wahySurfaceTint: '#eff6ff', // --wahy-surface-tint
  wahyErrorNotice: '#ffdad6', // --wahy-error-notice
} as const;

export type TokenName = keyof typeof TOKENS;

/** قيمة توكن جاهزة للكانفس. */
export function token(name: TokenName): string { return TOKENS[name]; }
