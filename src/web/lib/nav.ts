import { ClipboardList, Files, FolderOpen, House, Import, ListChecks, type LucideIcon, Mail, MessageSquare, Settings, Users, Wrench } from 'lucide-react';
import type { OverviewCounts } from '../../shared/auth.ts';
import type { TextKey } from '../lang/index.ts';
import { webExtension } from '../extensions.ts';

export interface NavItem {
  /** Catalog key of the label (shown in the interface language). */
  label: TextKey;
  path: string;
  icon: LucideIcon;
  /** Extra search words for the command palette, German and English (never shown). */
  keywords?: string;
  /** Module the user needs at least read access to; undefined = everyone. */
  module?: string;
  /** Rail section: top (no label), the labelled groups, the rail foot, or only the command palette (reached from another page). */
  group: 'top' | 'main' | 'office' | 'foot' | 'palette';
  /** Own tab in the phone tab bar; everything else sits behind "Mehr". */
  tab?: boolean;
}

/** Labels of the labelled rail groups, in their order. */
export const NAV_GROUPS = { main: 'nav.group.main', office: 'nav.group.office' } as const satisfies Record<string, TextKey>;

/** Main navigation. Each module adds its entry here; the command palette reads the same list. */
export const nav: NavItem[] = [
  { label: 'nav.overview', path: '/', icon: House, keywords: 'start dashboard home now due jetzt dran fällig fristen übersicht overview', group: 'top', tab: true },
  { label: 'nav.employees', path: '/beschaeftigte', icon: Users, keywords: 'employees staff people beschäftigte mitarbeiter personal azubi eintritt austritt', module: 'records', group: 'main', tab: true },
  { label: 'nav.instructions', path: '/unterweisungen', icon: MessageSquare, keywords: 'instructions training signature unterweisung schulung liste unterschrift', module: 'records', group: 'main', tab: true },
  { label: 'nav.equipment', path: '/geraete', icon: Wrench, keywords: 'equipment machines inspection defect geräte maschinen leiter prüfung mangel arbeitsmittel', module: 'records', group: 'main' },
  { label: 'nav.assessment', path: '/beurteilung', icon: ClipboardList, keywords: 'risk assessment hazards measures gefährdungsbeurteilung gefährdung maßnahmen wirksamkeit', module: 'workplace', group: 'main' },
  { label: 'nav.folder', path: '/mappe', icon: FolderOpen, keywords: 'folder pdf print inspection visit mappe drucken aufsicht besuch', module: 'workplace', group: 'main' },
  { label: 'nav.tasks', path: '/aufgaben', icon: ListChecks, keywords: 'todo tasks due assigned erledigen zuständig frist aufgaben', group: 'office' },
  { label: 'nav.documents', path: '/dokumente', icon: Files, keywords: 'documents files folders upload dateien ordner protokoll formulare dokumente', module: 'documents', group: 'office' },
  { label: 'nav.communication', path: '/kommunikation', icon: Mail, keywords: 'e-mail newsletter message mail rundschreiben nachricht kommunikation', module: 'communication', group: 'office' },
  { label: 'nav.settings', path: '/einstellungen', icon: Settings, keywords: 'settings organisation accounts roles api audit stammdaten zugänge rollen protokoll einstellungen', group: 'foot' },
  { label: 'nav.persons', path: '/personen', icon: Users, keywords: 'persons contacts addresses privacy kontakte adressen datenschutz stammdaten personen', module: 'persons', group: 'palette' },
  { label: 'nav.import', path: '/uebernahme', icon: Import, keywords: 'import excel csv list übernahme liste tabelle einlesen', module: 'records', group: 'palette' },
  // A fork's entries (extensions.ts); none upstream.
  ...webExtension.nav,
];

/** The entries a user sees: modules with read access. */
export function navFor(permissions: Record<string, string>): NavItem[] {
  return nav.filter((n) => !n.module || (permissions[n.module] ?? 'none') !== 'none');
}

/** Waiting work per rail entry: a plain number at its right edge (0 or unknown shows nothing). */
export function navCount(path: string, c: OverviewCounts | undefined): number {
  if (!c) return 0;
  return path === '/aufgaben' ? c.myTasks : path === '/' ? (c.due?.now ?? 0) : 0;
}
