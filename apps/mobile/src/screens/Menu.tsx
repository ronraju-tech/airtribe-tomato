import type { Schemas } from '@airtribe/api-client';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, SectionList, Text, View } from 'react-native';
import type { Route } from '../App';
import { brand } from '../brand';
import { type Cart, change, count, rupees, total } from '../cart';
import { api, message } from '../session';
import { Button, ErrorText, Header, Loading, s } from '../ui';

type Item = Schemas['Menu']['categories'][number]['items'][number];
const VEG: Record<string, string> = { veg: '🟢', non_veg: '🔴', egg: '🟡' };

/** Why the modifier choice is incomplete, or null. */
export function choiceProblem(groups: Item['modifierGroups'], chosen: string[]) {
  for (const g of groups) {
    const n = g.modifiers.filter((m) => chosen.includes(m.id)).length;
    if (n < g.minSelect) return `Choose ${g.minSelect === 1 ? 'one' : `at least ${g.minSelect}`} for ${g.name}`;
    if (n > g.maxSelect) return `Choose at most ${g.maxSelect} for ${g.name}`;
  }
  return null;
}

export function MenuScreen({ cart, setCart, go }: { cart: Cart; setCart: (c: Cart) => void; go: (r: Route) => void }) {
  const [menu, setMenu] = useState<Schemas['Menu'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<Item | null>(null);
  const load = () => api.GET('/v1/store/outlets/{outletId}/menu', { params: { path: { outletId: brand.outletId } } })
    .then(({ data, error }) => { if (data) { setMenu(data); setError(null); } else setError(message(error)); });
  useEffect(() => { void load(); }, []);

  const add = (item: Item, modifierIds: string[] = []) => {
    const mods = item.modifierGroups.flatMap((g) => g.modifiers).filter((m) => modifierIds.includes(m.id));
    setCart(change(cart, { itemId: item.id, name: [item.name, ...mods.map((m) => m.name)].join(', '), modifierIds, unitPricePaise: item.pricePaise + mods.reduce((a, m) => a + m.pricePaise, 0) }, 1));
  };
  if (!menu) return <><Header title={brand.name} />{error ? <View style={s.center}><ErrorText error={error} /><Button title="Try again" onPress={() => void load()} /></View> : <Loading />}</>;

  const open = menu.outletStatus === 'open';
  return (
    <>
      <Header title={brand.name} />
      {!open && <Text style={[s.error, { paddingHorizontal: 16 }]}>{menu.outletStatus === 'paused' ? 'Not taking orders right now.' : 'Closed right now.'} You can still browse.</Text>}
      <SectionList
        sections={menu.categories.map((c) => ({ title: c.name, data: c.items }))}
        keyExtractor={(i) => i.id}
        onRefresh={() => void load()} refreshing={false}
        renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={s.section}>{section.title}</Text>}
        renderItem={({ item }) => (
          <View style={s.row}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={s.name}>{VEG[item.vegType ?? ''] ?? ''} {item.name}</Text>
              {item.description && <Text style={s.muted}>{item.description}</Text>}
              <Text style={s.muted}>{rupees(item.pricePaise)}{item.inStock ? '' : ' · Sold out'}</Text>
            </View>
            {item.inStock && open && <Button secondary title="Add" onPress={() => (item.modifierGroups.length ? setPicking(item) : add(item))} />}
          </View>
        )}
      />
      {count(cart) > 0 && <View style={s.bar}><Button title={`View cart · ${count(cart)} items · ${rupees(total(cart))}`} onPress={() => go({ name: 'checkout' })} /></View>}
      {picking && <Modifiers item={picking} onCancel={() => setPicking(null)} onAdd={(ids) => { add(picking, ids); setPicking(null); }} />}
    </>
  );
}

function Modifiers({ item, onAdd, onCancel }: { item: Item; onAdd: (ids: string[]) => void; onCancel: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const problem = choiceProblem(item.modifierGroups, chosen);
  const toggle = (groupMax: number, groupIds: string[], id: string) => setChosen((c) => {
    if (c.includes(id)) return c.filter((x) => x !== id);
    // A pick-one group swaps the choice instead of refusing it.
    return groupMax === 1 ? [...c.filter((x) => !groupIds.includes(x)), id] : [...c, id];
  });
  return (
    <Modal animationType="slide" onRequestClose={onCancel}>
      <Header title={item.name} back={onCancel} />
      <ScrollView>
        {item.modifierGroups.map((g) => (
          <View key={g.id}>
            <Text style={s.section}>{g.name} <Text style={s.muted}>{g.minSelect ? '(required)' : '(optional)'}</Text></Text>
            {g.modifiers.map((m) => (
              <Pressable key={m.id} accessibilityRole="checkbox" accessibilityState={{ checked: chosen.includes(m.id), disabled: !m.inStock }} disabled={!m.inStock}
                onPress={() => toggle(g.maxSelect, g.modifiers.map((x) => x.id), m.id)} style={s.row}>
                <Text style={s.name}>{chosen.includes(m.id) ? '☑' : '☐'} {m.name}{m.inStock ? '' : ' (sold out)'}</Text>
                {m.pricePaise > 0 && <Text style={s.muted}>+{rupees(m.pricePaise)}</Text>}
              </Pressable>
            ))}
          </View>
        ))}
      </ScrollView>
      <View style={s.bar}><ErrorText error={chosen.length ? problem : null} /><Button title="Add to cart" disabled={!!problem} onPress={() => onAdd(chosen)} /></View>
    </Modal>
  );
}
