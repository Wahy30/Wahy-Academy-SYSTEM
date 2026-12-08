import { ActionButton } from '../ui/actions/ActionButton';
import { useState, type ReactNode, type Ref } from 'react';
import { TextField } from './TextField';
import './form.css';

/**
 * حقل كلمة سر مشترك (Layer 2 — ٨ ديسمبر ٢٠٢٦): نفس `TextField` + زرار «إظهار» جوّه الحقل.
 * الجسم كان محلي في شاشة الدخول، والملك قرر رقيته لطبقة الفورم (٨ ديسمبر ٢٠٢٦) بدل ما يفضل
 * نسخة مستثناة من كل إصلاح بيتعمل في الحقل المشترك.
 *
 * aria-label ثابت بالعربي + aria-pressed: الزرار بيشتغل ويطفي (مش تاب ومش لينك)، فالقارئ الصوتي
 * بيقول «إظهار كلمة السر، مضغوط» = النص ظاهر. تغيير الاسم مع الحالة بيخلط القارئ الصوتي.
 */
export type PasswordFieldProps = {
  label: ReactNode;
  ariaLabel?: string;
  labelHidden?: boolean;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  name?: string;
  className?: string;
  inputMode?: 'text' | 'numeric';
  placeholder?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  minLength?: number;
  pattern?: string;
  autoComplete?: string;
  help?: ReactNode;
  error?: ReactNode;
  reason?: string | null;
  layout?: 'stacked' | 'inline';
  labelClassName?: string;
  onBlur?: () => void;
  inputRef?: Ref<HTMLInputElement>;
};

export function PasswordField({ inputRef, ...props }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return <TextField {...props} inputRef={inputRef} type={shown ? 'text' : 'password'} trailing={
    <ActionButton shape="legacy" reasonVisible={false} className="wahy-password-reveal" ariaLabel="إظهار كلمة السر" ariaPressed={shown} onClick={() => setShown((v) => !v)} label={<>
      <EyeIcon crossed={shown} />
    </>} />
  } />;
}

/** أيقونة العين: مفتوحة = النص مخفي وده اللي هيعمله الضغط، مشطوبة = النص ظاهر. */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {crossed
        ? <><path d="M3 3l18 18" /><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c6.4 0 10 6 10 6a17.6 17.6 0 0 1-3.4 3.9" /><path d="M6.3 7.5A17.4 17.4 0 0 0 2 12s3.6 6 10 6a9.9 9.9 0 0 0 4-.8" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>
        : <><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="3" /></>}
    </svg>
  );
}
