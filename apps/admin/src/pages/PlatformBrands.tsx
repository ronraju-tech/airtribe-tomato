import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select } from '@airtribe/ui';
import { type FormEvent, useEffect, useState } from 'react';
import { api, enterBrand, message } from '../api.js';

type AdminBrand = Schemas['AdminBrand'];

/** Platform admin: onboard brands and change their status (LLD 4.6). */
export function PlatformBrands() {
  const [brands, setBrands] = useState<AdminBrand[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ slug: '', name: '', plan: 'starter' as AdminBrand['plan'], orderPrefix: '' });
  const load = async () => { const { data, error } = await api.GET('/v1/platform/brands'); if (data) setBrands(data.items); else setError(message(error)); };
  useEffect(() => { void load(); }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    const { error } = await api.POST('/v1/platform/brands', { body: form });
    if (error) return setError(message(error));
    setForm({ slug: '', name: '', plan: 'starter', orderPrefix: '' });
    await load();
  }
  async function enter(b: AdminBrand) {
    const reason = prompt(`Why are you entering ${b.name}? This is logged.`)?.trim();
    if (!reason) return;
    const { data, error } = await api.POST('/v1/platform/impersonate', { body: { brandId: b.id, reason } });
    if (data) enterBrand(data.accessToken); else setError(message(error));
  }
  async function status(id: string, status: AdminBrand['status']) {
    const { error } = await api.PUT('/v1/platform/brands/{brandId}/status', { params: { path: { brandId: id } }, body: { status } });
    if (error) setError(message(error)); else await load();
  }

  return (
    <>
      <h1>Brands</h1>
      <ErrorText error={error} />
      <Card title="Onboard a brand">
        <form onSubmit={create} className="row">
          <Field label="Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Field label="Slug" required pattern="[a-z0-9-]+" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} />
          <Field label="Order prefix" required maxLength={4} value={form.orderPrefix} onChange={(e) => setForm({ ...form, orderPrefix: e.target.value.toUpperCase() })} />
          <Select label="Plan" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value as AdminBrand['plan'] })}>
            <option value="starter">Starter</option><option value="growth">Growth</option><option value="chain">Chain</option>
          </Select>
          <div><Button type="submit">Create</Button></div>
        </form>
      </Card>
      <Card>
        <table>
          <thead><tr><th>Brand</th><th>Slug</th><th>Plan</th><th>Status</th><th /></tr></thead>
          <tbody>
            {brands.map((b) => (
              <tr key={b.id}>
                <td>{b.name}</td><td>{b.slug}</td><td>{b.plan}</td><td>{b.status}</td>
                <td className="row">
                  <Button variant="secondary" onClick={() => void enter(b)}>Enter as support</Button>
                  {b.status === 'live'
                  ? <Button variant="danger" onClick={() => status(b.id, 'suspended')}>Suspend</Button>
                  : <Button variant="secondary" onClick={() => status(b.id, 'live')}>Make live</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
