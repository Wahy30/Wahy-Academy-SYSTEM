declare module '*.xml?raw' { const content: string; export default content; }
import type { OdooMenuItem } from './menu-tree';
export function mountNavbar(target: HTMLElement, opts: { menus: OdooMenuItem[]; onSelect: (menu: OdooMenuItem) => void; isSmall: boolean; session?: unknown }): Promise<() => void>;
