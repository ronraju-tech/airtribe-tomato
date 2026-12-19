import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { type Cart } from './cart';
import { Checkout } from './screens/Checkout';
import { Login } from './screens/Login';
import { MenuScreen } from './screens/Menu';
import { Tracking } from './screens/Tracking';
import { onSession, refresh, signedIn } from './session';
import { registerPush } from './push';
import { Loading, s } from './ui';

export type Route = { name: 'menu' } | { name: 'checkout' } | { name: 'login'; then: Route } | { name: 'order'; id: string };

/** Menu to tracking (LLD 7.1). A tiny route state instead of a navigation library: four screens, one stack. */
export function App() {
  const [route, go] = useState<Route>({ name: 'menu' });
  const [cart, setCart] = useState<Cart>({});
  const [ready, setReady] = useState(false);
  const authed = useSyncExternalStore(onSession, signedIn);
  useEffect(() => { void refresh().finally(() => setReady(true)); }, []);
  useEffect(() => { if (authed) void registerPush().catch(() => undefined); }, [authed]);

  if (!ready) return <Loading />;
  let screen;
  if (route.name === 'checkout' && !authed) screen = <Login onDone={() => go(route)} onBack={() => go({ name: 'menu' })} />;
  else if (route.name === 'login') screen = <Login onDone={() => go(route.then)} onBack={() => go({ name: 'menu' })} />;
  else if (route.name === 'checkout') screen = <Checkout cart={cart} setCart={setCart} go={go} />;
  else if (route.name === 'order') screen = <Tracking id={route.id} go={go} />;
  else screen = <MenuScreen cart={cart} setCart={setCart} go={go} />;
  return <View style={s.screen}><StatusBar style="light" />{screen}</View>;
}
