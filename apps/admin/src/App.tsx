import { Shell } from '@airtribe/ui';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, exitBrand, getSession, impersonating, onSession, refresh, setSession } from './api.js';
import { Campaigns } from './pages/Campaigns.js';
import { Coupons } from './pages/Coupons.js';
import { Login } from './pages/Login.js';
import { Menu } from './pages/Menu.js';
import { OutletDetail } from './pages/OutletDetail.js';
import { Outlets } from './pages/Outlets.js';
import { FakeDelivery } from './pages/FakeDelivery.js';
import { PlatformBrands } from './pages/PlatformBrands.js';
import { PlatformSupport } from './pages/PlatformSupport.js';
import { Reports } from './pages/Reports.js';
import { Staff } from './pages/Staff.js';

const useHash = () => {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => { const f = () => setHash(location.hash || '#/'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return hash;
};

export function App() {
  const session = useSyncExternalStore(onSession, getSession);
  const [restoring, setRestoring] = useState(true);
  const hash = useHash();
  useEffect(() => { void refresh().finally(() => setRestoring(false)); }, []);

  if (restoring) return <p style={{ padding: '2rem' }}>Loading…</p>;
  if (!session) return <Login />;

  const signOut = () => {
    if (impersonating()) return void exitBrand();
    void api.POST('/v1/auth/logout', { body: { refreshToken: session.refreshToken } }); setSession(null);
  };
  const platform = session.roles.includes('platform_admin');
  const support = platform || session.roles.includes('platform_support');
  const brandStaff = !!session.brandId && session.roles.some((r) => ['brand_owner', 'brand_manager', 'platform_admin'].includes(r));
  const owner = !!session.brandId && session.roles.some((r) => r === 'brand_owner' || r === 'platform_admin');
  const nav = [
    ...(brandStaff ? [{ href: '#/menu', label: 'Menu' }, { href: '#/outlets', label: 'Outlets' }, { href: '#/coupons', label: 'Coupons' }, { href: '#/campaigns', label: 'Campaigns' }, { href: '#/reports', label: 'Reports' }] : []),
    ...(owner ? [{ href: '#/staff', label: 'Staff' }] : []),
    ...(support ? [{ href: '#/platform/support', label: 'Support (platform)' }] : []),
    ...(platform ? [{ href: '#/platform/brands', label: 'Brands (platform)' }, { href: '#/platform/fake-3pl', label: 'Fake delivery' }] : []),
  ];

  const outlet = hash.match(/^#\/outlets\/([0-9a-f-]{36})$/)?.[1];
  let page;
  if (brandStaff && hash.startsWith('#/menu')) page = <Menu />;
  else if (brandStaff && outlet) page = <OutletDetail id={outlet} />;
  else if (brandStaff && hash.startsWith('#/outlets')) page = <Outlets />;
  else if (brandStaff && hash.startsWith('#/coupons')) page = <Coupons />;
  else if (brandStaff && hash.startsWith('#/campaigns')) page = <Campaigns />;
  else if (brandStaff && hash.startsWith('#/reports')) page = <Reports />;
  else if (owner && hash.startsWith('#/staff')) page = <Staff />;
  else if (support && hash.startsWith('#/platform/support')) page = <PlatformSupport admin={platform} />;
  else if (platform && hash.startsWith('#/platform/brands')) page = <PlatformBrands />;
  else if (platform && hash.startsWith('#/platform/fake-3pl')) page = <FakeDelivery />;
  else if (nav[0]) { location.hash = nav[0].href; return null; }
  else page = <p>Your account has no admin access. Outlet staff use the outlet console.</p>;

  const banner = impersonating() && (
    <p role="status" className="ui-error">You are inside this brand as support for up to 30 minutes. Everything you do is logged. <button type="button" onClick={() => void exitBrand()}>Leave brand</button></p>
  );
  return <Shell brand="Restaurant admin" nav={nav} current={hash} onSignOut={signOut}>{banner}{page}</Shell>;
}
