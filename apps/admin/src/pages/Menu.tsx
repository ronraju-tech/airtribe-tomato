import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, rupees, Select } from '@airtribe/ui';
import { put } from '@vercel/blob/client';
import { type FormEvent, useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Cat = Schemas['Category'];
type It = Schemas['Item'];
type Group = Schemas['ModifierGroup'] & { modifiers: Schemas['Modifier'][] };

const toPaise = (rupeesText: string) => Math.round(Number(rupeesText) * 100);

/** Menu editor (T20): categories, items with photos and modifier groups. Changes reach outlet menus within a minute. */
export function Menu() {
  const [cats, setCats] = useState<Cat[]>([]);
  const [items, setItems] = useState<It[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const load = async () => {
    const [c, i, g] = await Promise.all([api.GET('/v1/admin/categories'), api.GET('/v1/admin/items'), api.GET('/v1/admin/modifier-groups')]);
    if (c.data) setCats(c.data.items);
    if (i.data) setItems(i.data.items);
    // shortcut: modifiers have no list route yet, so the editor shows the ones added this session.
    if (g.data) setGroups((prev) => g.data.items.map((x) => ({ ...x, modifiers: prev.find((p) => p.id === x.id)?.modifiers ?? [] })));
    const failed = [c, i, g].find((r) => r.error);
    if (failed) setError(message(failed.error));
  };
  useEffect(() => { void load(); }, []);
  const run = async (p: Promise<{ error?: unknown }>) => { const { error } = await p; if (error) setError(message(error)); else { setError(null); await load(); } };

  return (
    <>
      <h1>Menu</h1>
      <ErrorText error={error} />
      <Categories cats={cats} run={run} />
      <Card title="Items">
        <NewItem cats={cats} run={run} />
        <table>
          <thead><tr><th>Photo</th><th>Item</th><th>Category</th><th>Price</th><th>Modifier groups</th><th /></tr></thead>
          <tbody>
            {items.map((i) => editing === i.id
              ? <EditItem key={i.id} item={i} cats={cats} done={() => setEditing(null)} run={run} />
              : (
                <tr key={i.id}>
                  <td><Photo item={i} run={run} onError={setError} /></td>
                  <td>{i.name}{i.vegType && <small> · {i.vegType.replace('_', '-')}</small>}</td>
                  <td>{cats.find((c) => c.id === i.categoryId)?.name ?? '—'}</td>
                  <td>{rupees(i.basePricePaise)}</td>
                  <td>
                    {groups.map((g) => (
                      <label key={g.id} style={{ display: 'block' }}>
                        <input type="checkbox" checked={i.modifierGroupIds.includes(g.id)} onChange={(e) => {
                          const ids = e.target.checked ? [...i.modifierGroupIds, g.id] : i.modifierGroupIds.filter((x) => x !== g.id);
                          void run(api.PUT('/v1/admin/items/{itemId}/modifier-groups', { params: { path: { itemId: i.id } }, body: { groupIds: ids } }));
                        }} /> {g.name}
                      </label>
                    ))}
                  </td>
                  <td className="row" style={{ flexWrap: 'nowrap' }}>
                    <Button variant="secondary" onClick={() => setEditing(i.id)}>Edit</Button>
                    <Button variant="danger" onClick={() => run(api.DELETE('/v1/admin/items/{itemId}', { params: { path: { itemId: i.id } } }))}>Archive</Button>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </Card>
      <Groups groups={groups} setGroups={setGroups} run={run} onError={setError} />
    </>
  );
}

type Run = (p: Promise<{ error?: unknown }>) => Promise<void>;

function Categories({ cats, run }: { cats: Cat[]; run: Run }) {
  const [name, setName] = useState('');
  const add = (e: FormEvent) => { e.preventDefault(); void run(api.POST('/v1/admin/categories', { body: { name, sort: cats.length } })).then(() => setName('')); };
  return (
    <Card title="Categories">
      <form onSubmit={add} className="row">
        <Field label="New category" required value={name} onChange={(e) => setName(e.target.value)} />
        <div><Button type="submit">Add</Button></div>
      </form>
      <ul>{cats.map((c) => (
        <li key={c.id}>{c.name} <Button variant="secondary" onClick={() => run(api.DELETE('/v1/admin/categories/{categoryId}', { params: { path: { categoryId: c.id } } }))}>Archive</Button></li>
      ))}</ul>
    </Card>
  );
}

function NewItem({ cats, run }: { cats: Cat[]; run: Run }) {
  const empty = { name: '', price: '', categoryId: '', vegType: '' };
  const [f, setF] = useState(empty);
  const add = (e: FormEvent) => {
    e.preventDefault();
    void run(api.POST('/v1/admin/items', { body: { name: f.name, basePricePaise: toPaise(f.price), categoryId: f.categoryId || null, vegType: (f.vegType || null) as It['vegType'] } })).then(() => setF(empty));
  };
  return (
    <form onSubmit={add} className="row">
      <Field label="Item name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <Field label="Price (₹)" required type="number" min="0" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
      <Select label="Category" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
        <option value="">None</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      <Select label="Type" value={f.vegType} onChange={(e) => setF({ ...f, vegType: e.target.value })}>
        <option value="">Not set</option><option value="veg">Veg</option><option value="non_veg">Non-veg</option><option value="egg">Egg</option>
      </Select>
      <div><Button type="submit">Add item</Button></div>
    </form>
  );
}

function EditItem({ item, cats, done, run }: { item: It; cats: Cat[]; done: () => void; run: Run }) {
  const [f, setF] = useState({ name: item.name, price: String(item.basePricePaise / 100), categoryId: item.categoryId ?? '' });
  const save = () => void run(api.PATCH('/v1/admin/items/{itemId}', { params: { path: { itemId: item.id } }, body: { name: f.name, basePricePaise: toPaise(f.price), categoryId: f.categoryId || null } })).then(done);
  return (
    <tr>
      <td />
      <td><Field label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></td>
      <td><Select label="Category" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}><option value="">None</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></td>
      <td><Field label="Price (₹)" type="number" min="0" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></td>
      <td />
      <td className="row" style={{ flexWrap: 'nowrap' }}><Button onClick={save}>Save</Button><Button variant="secondary" onClick={done}>Cancel</Button></td>
    </tr>
  );
}

/** Uploads straight to Vercel Blob with a client token from the API (T15), then saves the URL on the item. */
function Photo({ item, run, onError }: { item: It; run: Run; onError: (e: string) => void }) {
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    if (file.size > 5 * 1024 * 1024) return onError('Photos must be 5 MB or smaller');
    setBusy(true);
    const { data, error } = await api.POST('/v1/admin/items/{itemId}/photo-upload', { params: { path: { itemId: item.id } }, body: { contentType: file.type as 'image/jpeg' } });
    if (!data) { setBusy(false); return onError(message(error)); }
    try {
      const blob = await put(data.pathname, file, { access: 'public', token: data.clientToken, contentType: file.type });
      await run(api.PUT('/v1/admin/items/{itemId}/photo', { params: { path: { itemId: item.id } }, body: { url: blob.url } }));
    } catch (e) {
      onError(`Upload failed: ${(e as Error).message}`);
    }
    setBusy(false);
  }
  return (
    <label style={{ cursor: 'pointer' }}>
      {item.photoKey ? <img src={item.photoKey} alt={item.name} width={56} height={56} style={{ objectFit: 'cover', borderRadius: 6 }} /> : <span>{busy ? 'Uploading…' : 'Add photo'}</span>}
      <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
    </label>
  );
}

function Groups({ groups, setGroups, run, onError }: { groups: Group[]; setGroups: (f: (g: Group[]) => Group[]) => void; run: Run; onError: (e: string) => void }) {
  const [g, setG] = useState({ name: '', minSelect: '0', maxSelect: '1' });
  const [m, setM] = useState({ groupId: '', name: '', price: '0' });
  const addGroup = (e: FormEvent) => { e.preventDefault(); void run(api.POST('/v1/admin/modifier-groups', { body: { name: g.name, minSelect: Number(g.minSelect), maxSelect: Number(g.maxSelect) } })).then(() => setG({ name: '', minSelect: '0', maxSelect: '1' })); };
  async function addModifier(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await api.POST('/v1/admin/modifiers', { body: { groupId: m.groupId, name: m.name, pricePaise: toPaise(m.price) } });
    if (!data) return onError(message(error));
    setGroups((gs) => gs.map((x) => (x.id === data.groupId ? { ...x, modifiers: [...x.modifiers, data] } : x)));
    setM({ ...m, name: '', price: '0' });
  }
  return (
    <Card title="Modifier groups">
      <form onSubmit={addGroup} className="row">
        <Field label="Group name" required placeholder="Spice level" value={g.name} onChange={(e) => setG({ ...g, name: e.target.value })} />
        <Field label="Pick at least" type="number" min="0" value={g.minSelect} onChange={(e) => setG({ ...g, minSelect: e.target.value })} />
        <Field label="Pick at most" type="number" min="1" value={g.maxSelect} onChange={(e) => setG({ ...g, maxSelect: e.target.value })} />
        <div><Button type="submit">Add group</Button></div>
      </form>
      <form onSubmit={addModifier} className="row">
        <Select label="Group" required value={m.groupId} onChange={(e) => setM({ ...m, groupId: e.target.value })}>
          <option value="">Choose…</option>{groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </Select>
        <Field label="Option" required placeholder="Extra hot" value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} />
        <Field label="Extra price (₹)" type="number" min="0" step="0.01" value={m.price} onChange={(e) => setM({ ...m, price: e.target.value })} />
        <div><Button type="submit">Add option</Button></div>
      </form>
      <ul>{groups.map((x) => <li key={x.id}>{x.name} (pick {x.minSelect} to {x.maxSelect}){x.modifiers.length > 0 && `: ${x.modifiers.map((o) => `${o.name}${o.pricePaise ?  ` +${rupees(o.pricePaise)}` : ''}`).join(', ')}`}</li>)}</ul>
    </Card>
  );
}
