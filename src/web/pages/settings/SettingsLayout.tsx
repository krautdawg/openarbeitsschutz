import { ADMIN_ROLE } from '../../../shared/access.ts';
import { useLayoutEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import type { Me } from '../../../shared/auth.ts';
import { PageHead } from '../../components/PageHead.tsx';
import { webExtension } from '../../extensions.ts';
import { useText } from '../../lang/index.ts';

export function SettingsLayout({ me }: { me: Me }) {
  const tx = useText();
  const { pathname } = useLocation();
  const bar = useRef<HTMLElement>(null);
  // On a phone the tabs scroll sideways: bring the open one into view.
  useLayoutEffect(() => {
    const tab = bar.current?.querySelector<HTMLElement>('[aria-current]');
    if (tab) bar.current!.scrollLeft = tab.offsetLeft - bar.current!.offsetLeft - (bar.current!.clientWidth - tab.offsetWidth) / 2;
  }, [pathname]);
  const tabs = [
    { to: '/einstellungen', label: tx('settings.tab.organization'), show: true },
    { to: '/einstellungen/betrieb', label: tx('settings.tab.business'), show: me.permissions.workplace !== 'none' },
    { to: '/einstellungen/betreuung', label: tx('settings.tab.care'), show: me.permissions.workplace !== 'none' },
    { to: '/einstellungen/themen', label: tx('settings.tab.topics'), show: me.permissions.workplace !== 'none' },
    { to: '/einstellungen/sicherheit', label: tx('settings.tab.security'), show: true },
    { to: '/einstellungen/email', label: tx('settings.tab.mail'), show: me.permissions.communication !== 'none' },
    { to: '/einstellungen/felder', label: tx('settings.tab.fields'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/datenschutz', label: tx('settings.tab.privacy'), show: me.permissions.persons !== 'none' },
    { to: '/einstellungen/aufbewahrung', label: tx('settings.tab.retention'), show: me.permissions.workplace === 'write' && me.permissions.records === 'write' },
    { to: '/einstellungen/zugaenge', label: tx('settings.tab.users'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/rollen', label: tx('settings.tab.roles'), show: me.permissions.settings !== 'none' },
    { to: '/einstellungen/api', label: tx('settings.tab.api'), show: me.permissions.api !== 'none' },
    { to: '/einstellungen/agenten', label: tx('agents.title'), show: true },
    { to: '/einstellungen/webhooks', label: tx('settings.tab.webhooks'), show: me.permissions.api === 'write' && me.permissions.settings === 'write' },
    { to: '/einstellungen/export', label: tx('settings.tab.export'), show: me.roles.includes(ADMIN_ROLE) },
    { to: '/einstellungen/protokoll', label: tx('settings.tab.audit'), show: me.permissions.audit !== 'none' },
  ];
  return (
    <div className="page">
      <PageHead title={tx('settings.title')} />
      <nav ref={bar} className="subnav subnav-wrap" aria-label={tx('settings.title')}>
        {tabs.filter((t) => t.show && !webExtension.hiddenSettings.includes(t.to)).map((t) => <NavLink key={t.to} to={t.to} end={t.to !== '/einstellungen/themen'}>{t.label}</NavLink>)}
      </nav>
      <Outlet />
    </div>
  );
}
