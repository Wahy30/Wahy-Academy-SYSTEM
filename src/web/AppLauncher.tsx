import * as React from "react";
import "./AppLauncher.css";
import { Icon } from "./icons";

export interface LauncherSection {
  id: string;
  label: string;
  iconSrc: string;
  href: string;
  accent?: string;
  /** أيقونة رمزية من icons.tsx بتظهر لو الـPNG مش موجود */
  iconName?: string;
}

export interface AppLauncherProps {
  sections?: LauncherSection[];
  onNavigate?: (section: LauncherSection) => void;
}

type LauncherLinkStyle = React.CSSProperties & {
  "--launcher-accent"?: string;
};

export const DEFAULT_SECTIONS: LauncherSection[] = [
  {
    id: "sales",
    label: "المبيعات والعملاء",
    iconSrc: "/launcher-icons/sales.png",
    href: "#/families",
  },
  {
    id: "accounting",
    label: "الحسابات",
    iconSrc: "/launcher-icons/accounting.png",
    href: "#/billing",
  },
  {
    id: "education",
    label: "التعليم",
    iconSrc: "/launcher-icons/education.png",
    href: "#/teachers",
  },
  {
    id: "reports",
    label: "التقارير",
    iconSrc: "/launcher-icons/reports.png",
    href: "#/reports",
  },
  {
    id: "settings",
    label: "الإعدادات",
    iconSrc: "/launcher-icons/settings.png",
    href: "#/settings",
  },
  {
    id: "dashboard",
    label: "الداشبورد",
    iconSrc: "/launcher-icons/dashboard.png",
    href: "#/home",
  },
];

export default function AppLauncher({
  sections = DEFAULT_SECTIONS,
  onNavigate,
}: AppLauncherProps) {
  const [failed, setFailed] = React.useState<Record<string, boolean>>({});
  return (
    <div className="launcher-page" dir="rtl" lang="ar">
      <div className="launcher-content">
        <header className="launcher-heading">
          <h1 className="launcher-title">وحي أكاديمي</h1>
          <p className="launcher-hint">اختر القسم</p>
        </header>

        <nav className="launcher-grid" aria-label="الأقسام الرئيسية">
          {sections.map((section) => {
            const style: LauncherLinkStyle | undefined = section.accent
              ? { "--launcher-accent": section.accent }
              : undefined;

            return (
              <a
                key={section.id}
                className="launcher-link"
                href={section.href}
                aria-label={section.label}
                style={style}
                onClick={(event) => {
                  if (
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey
                  ) {
                    return;
                  }

                  onNavigate?.(section);
                }}
              >
                <span className="launcher-icon">
                  {failed[section.id] && section.iconName
                    ? <Icon name={section.iconName} size={36} />
                    : <img
                        className="launcher-image"
                        src={section.iconSrc}
                        alt=""
                        width={42}
                        height={42}
                        onError={() => setFailed((f) => ({ ...f, [section.id]: true }))}
                      />}
                </span>
                <span className="launcher-label">{section.label}</span>
              </a>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
