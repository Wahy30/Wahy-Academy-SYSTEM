declare module '*.xml' { const templates: Record<string, unknown>; export default templates; }
import type { OdooMenuItem } from './menu-tree';
export function mountNavbar(target: HTMLElement, opts: { menus: OdooMenuItem[]; onSelect: (menu: OdooMenuItem) => void; isSmall: boolean; session?: unknown }): Promise<() => void>;
