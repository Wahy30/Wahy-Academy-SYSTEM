// المدخل الواحد لمكتبة الواجهة (توحيد الكومبوننتس، ٨ ديسمبر ٢٠٢٦): الشاشات بتستورد من `web/ui` بس —
// disabled-reason (ReasonedButton/reasonAttrs/DisabledReason) مش هنا بقصد: الاستيراد المباشر منه هو اللي
// reasoned-button-guard بيعدّه (القايمة بتنزل بس). الشاشات بتستخدم ActionButton.
// سطر استيراد واحد لكل شاشة بدل سطر لكل ملف جوه المكتبة (ده كمان اللي بيخلي دين الطبقات (ب) ينزل).
export * from './actions';
export * from './components';
export * from './Panel';
export * from './dialog';
export * from './date-picker';
export * from './icons';
export * from './notebook/Notebook';
export * from './notice';
export * from './pending';
export * from './ribbon/StateRibbon';
export * from './status-bar/StatusBar';
export * from './status/StatusPill';
export * from './status/tones';
export * from './StatePanel';
export * from './StatusNotice';
export * from './ScreenTitle';
export * from './ViewContainer';
export { FormSection } from './FormSection';
export { SectionTitle } from './SectionTitle';
export { FieldGroup } from './FieldGroup';
export { ActionRow } from './ActionRow';
export { ScreenHeading } from './ScreenHeading';
export { DetailList, DetailItem } from './DetailList';
export { RecordRow } from './RecordRow';
// ٨ ديسمبر ٢٠٢٦: الاختيار القابل للبحث — بديل `LabelSelect` لأي حقل بيختار من قايمة.
export * from './search-select';
// ٩ ديسمبر ٢٠٢٦: سياق شريط التحكم وهوكه — الطبقة الأولى، عشان شاشات الموديولات ماتستوردش من الشِل.
export { PanelCtx, useToolbar, useFormStatus, type PanelStore } from './panel-store';
