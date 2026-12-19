import type { Schemas } from '@airtribe/api-client';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { Route } from '../App';
import { brand } from '../brand';
import { type Cart, change, quoteItems, rupees } from '../cart';
import { api, message } from '../session';
import { Button, ErrorText, Header, s } from '../ui';

// Idempotency keys only need to be unique per attempt, not secret.
const uuid4 = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });

/**
 * Cart, order type, quote and place (LLD 5.4, 5.5).
 * shortcut: cash only, because online payment needs the Razorpay native SDK and a Razorpay account; add it with T48's store builds.
 * shortcut: delivery uses addresses saved on the website; add an address form with a map pin when mobile-first brands need it.
 */
export function Checkout({ cart, setCart, go }: { cart: Cart; setCart: (c: Cart) => void; go: (r: Route) => void }) {
  const [type, setType] = useState<'takeaway' | 'delivery'>('takeaway');
  const [addresses, setAddresses] = useState<Schemas['Address'][]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [quote, setQuote] = useState<Schemas['Quote'] | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [idemKey] = useState(uuid4);
  const lines = Object.values(cart);

  useEffect(() => { void api.GET('/v1/store/me/addresses').then(({ data }) => { if (data) { setAddresses(data.items); setAddressId(data.items[0]?.id ?? null); } }); }, []);
  useEffect(() => {
    setQuote(null);
    if (!lines.length || (type === 'delivery' && !addressId)) return;
    void api.POST('/v1/store/quotes', { body: { outletId: brand.outletId, type, items: quoteItems(cart), ...(type === 'delivery' && { addressId: addressId! }) } })
      .then(({ data, error }) => { if (data) { setQuote(data); setError(null); } else setError(message(error)); });
  }, [cart, type, addressId]);

  async function place() {
    setBusy(true);
    const { data, error } = await api.POST('/v1/store/orders', {
      headers: { 'Idempotency-Key': idemKey },
      body: { quoteId: quote!.quoteId, signature: quote!.signature, paymentMethod: 'cod', ...(note.trim() && { customerNote: note.trim() }) },
    });
    setBusy(false);
    if (!data) return setError(message(error));
    setCart({});
    go({ name: 'order', id: data.orderId });
  }

  const pill = (active: boolean) => [s.pill, active && { borderColor: brand.primaryColor, backgroundColor: '#fff7ed' }];
  return (
    <>
      <Header title="Your order" back={() => go({ name: 'menu' })} />
      <ScrollView>
        {lines.map((l) => (
          <View key={l.key} style={s.row}>
            <View style={{ flex: 1 }}><Text style={s.name}>{l.name}</Text><Text style={s.muted}>{rupees(l.unitPricePaise)}</Text></View>
            <View style={s.qty}>
              <Pressable accessibilityRole="button" accessibilityLabel={`One less ${l.name}`} style={s.pill} onPress={() => setCart(change(cart, l, -1))}><Text>−</Text></Pressable>
              <Text>{l.qty}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`One more ${l.name}`} style={s.pill} onPress={() => setCart(change(cart, l, 1))}><Text>+</Text></Pressable>
            </View>
          </View>
        ))}
        <Text style={s.section}>How do you want it?</Text>
        <View style={[s.qty, { paddingHorizontal: 16 }]}>
          {(['takeaway', 'delivery'] as const).map((t) => (
            <Pressable key={t} accessibilityRole="radio" accessibilityState={{ selected: type === t }} style={pill(type === t)} onPress={() => setType(t)}>
              <Text>{t === 'takeaway' ? 'Pick up' : 'Delivery'}</Text>
            </Pressable>
          ))}
        </View>
        {type === 'delivery' && (
          <View style={{ marginTop: 8 }}>
            {addresses.map((a) => (
              <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{ selected: addressId === a.id }} style={s.row} onPress={() => setAddressId(a.id)}>
                <Text style={{ flex: 1 }}>{addressId === a.id ? '◉' : '○'} {a.label ? `${a.label}: ` : ''}{a.line1}</Text>
              </Pressable>
            ))}
            {!addresses.length && <Text style={[s.muted, { paddingHorizontal: 16 }]}>Add a delivery address on our website first, then come back.</Text>}
          </View>
        )}
        <TextInput accessibilityLabel="Note for the kitchen" placeholder="Note for the kitchen (optional)" style={[s.input, { marginHorizontal: 16, fontSize: 16 }]} maxLength={300} value={note} onChangeText={setNote} />
        {quote && (
          <View style={{ paddingHorizontal: 16 }}>
            {([['Items', quote.subtotalPaise], ['Discount', -quote.discountPaise], ['Packaging', quote.packagingPaise], ['Delivery', quote.deliveryFeePaise], ['Taxes', quote.taxPaise]] as const)
              .filter(([, v]) => v !== 0).map(([k, v]) => <View key={k} style={[s.qty, { justifyContent: 'space-between' }]}><Text style={s.muted}>{k}</Text><Text style={s.muted}>{rupees(v)}</Text></View>)}
            <View style={[s.qty, { justifyContent: 'space-between', marginTop: 6 }]}><Text style={s.name}>To pay</Text><Text style={s.name}>{rupees(quote.totalPaise)}</Text></View>
          </View>
        )}
        <View style={{ paddingHorizontal: 16 }}><ErrorText error={error} /></View>
      </ScrollView>
      <View style={s.bar}><Button title={quote ? `Place order · pay ${rupees(quote.totalPaise)} in cash` : 'Getting price…'} disabled={!quote || busy} onPress={() => void place()} /></View>
    </>
  );
}
