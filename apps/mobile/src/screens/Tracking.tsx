import type { Schemas } from '@airtribe/api-client';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import type { Route } from '../App';
import { rupees } from '../cart';
import { api, message } from '../session';
import { Button, ErrorText, Header, Loading, s } from '../ui';

const LABEL: Record<string, string> = {
  PENDING_PAYMENT: 'Waiting for payment', PLACED: 'Sent to the kitchen', ACCEPTED: 'Being prepared', RIDER_ASSIGNED: 'Rider on the way to the kitchen',
  READY: 'Ready', PICKED_UP: 'On the way', DELIVERED: 'Delivered', COMPLETED: 'Collected', CANCELLED: 'Cancelled', REJECTED: 'The kitchen could not take this order',
};
const DONE = new Set(['DELIVERED', 'COMPLETED', 'CANCELLED', 'REJECTED']);

/** Order status, polled every 10 s until it ends (push messages arrive too, LLD 6.4). */
export function Tracking({ id, go }: { id: string; go: (r: Route) => void }) {
  const [order, setOrder] = useState<Schemas['StoreOrder'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const { data, error } = await api.GET('/v1/store/orders/{orderId}', { params: { path: { orderId: id } } });
      if (stop) return;
      if (data) { setOrder(data); setError(null); } else setError(message(error));
      if (!data || !DONE.has(data.status)) setTimeout(() => void tick(), 10_000);
    };
    void tick();
    return () => { stop = true; };
  }, [id]);

  if (!order) return <><Header title="Your order" back={() => go({ name: 'menu' })} />{error ? <ErrorText error={error} /> : <Loading />}</>;
  const d = order.delivery;
  return (
    <>
      <Header title={`Order #${order.number}`} back={() => go({ name: 'menu' })} />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 22, fontWeight: '700' }}>{LABEL[order.status] ?? order.status}</Text>
        {order.prepTimeMin && order.status === 'ACCEPTED' && <Text style={s.muted}>Ready in about {order.prepTimeMin} minutes</Text>}
        {d && d.riderName && (
          <View style={{ marginTop: 12 }}>
            <Text style={s.name}>{d.riderName}{d.riderPhoneMasked ? ` · ${d.riderPhoneMasked}` : ''}</Text>
            {d.etaDropAt && <Text style={s.muted}>Arriving by {new Date(d.etaDropAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</Text>}
            {d.trackingUrl && <Button secondary title="Track on map" onPress={() => void Linking.openURL(d.trackingUrl!)} />}
          </View>
        )}
        <Text style={[s.section, { paddingHorizontal: 0 }]}>Progress</Text>
        {order.timeline.map((t) => <Text key={t.status + t.at} style={s.muted}>{new Date(t.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}  {LABEL[t.status] ?? t.status}</Text>)}
        <Text style={[s.section, { paddingHorizontal: 0 }]}>Items</Text>
        {order.lines.map((l, i) => <Text key={i}>{l.qty} × {[l.name, ...l.modifiers.map((m) => m.name)].join(", ")}</Text>)}
        <Text style={[s.name, { marginTop: 8 }]}>Total {rupees(order.totalPaise)} · {order.paymentMethod === 'cod' ? 'cash' : 'paid online'}</Text>
        <ErrorText error={error} />
        <Button secondary title="Back to menu" onPress={() => go({ name: 'menu' })} />
      </ScrollView>
    </>
  );
}
