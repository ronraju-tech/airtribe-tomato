import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select, rupees } from '@airtribe/ui';
import { type FormEvent, useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Coupon = Schemas['Coupon'];
type Stats = Schemas['CouponStats'];

/** Coupon list, create form, pause and archive (T43). */
export function Coupons() {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [error, setError] = useState<string | null>(null);
  const empty = { code: '', kind: 'flat' as Coupon['kind'], value: '', maxDiscount: '', minOrder: '', totalLimit: '', perCustomer: '1', firstOrderOnly: false, endsAt: '' };
  const [f, setF] = useState(empty);
  const load = async () => { const { data, error } = await api.GET('/v1/admin/coupons'); if (data) setCoupons(data.items); else setError(message(error)); };
  useEffect(() => { void load(); }, []);

  const paise = (rupeesText: string) => Math.round(Number(rupeesText) * 100);
  async function create(e: FormEvent) {
    e.preventDefault();
    const value = f.kind === 'flat' ? paise(f.value) : f.kind === 'percent' ? Math.round(Number(f.value) * 100) : 0; // percent in basis points
    const { error } = await api.POST('/v1/admin/coupons', {
      body: {
        code: f.code, kind: f.kind, value, minOrderPaise: f.minOrder ? paise(f.minOrder) : 0, perCustomerLimit: Number(f.perCustomer), firstOrderOnly: f.firstOrderOnly,
        ...(f.maxDiscount && { maxDiscountPaise: paise(f.maxDiscount) }), ...(f.totalLimit && { totalLimit: Number(f.totalLimit) }),
        ...(f.endsAt && { endsAt: new Date(f.endsAt).toISOString() }),
      },
    });
    if (error) return setError(message(error));
    setF(empty); setError(null); void load();
  }
  async function patch(id: string, status: 'active' | 'paused') {
    const { error } = await api.PATCH('/v1/admin/coupons/{couponId}', { params: { path: { couponId: id } }, body: { status } });
    if (error) setError(message(error)); else void load();
  }
  async function archive(id: string) {
    const { error } = await api.DELETE('/v1/admin/coupons/{couponId}', { params: { path: { couponId: id } } });
    if (error) setError(message(error)); else void load();
  }
  async function showStats(id: string) {
    const { data, error } = await api.GET('/v1/admin/coupons/{couponId}/stats', { params: { path: { couponId: id } } });
    if (data) setStats({ ...stats, [id]: data }); else setError(message(error));
  }

  const offer = (c: Coupon) => (c.kind === 'flat' ? `${rupees(c.value)} off` : c.kind === 'percent' ? `${c.value / 100}% off${c.maxDiscountPaise ? `, up to ${rupees(c.maxDiscountPaise)}` : ''}` : 'Free delivery');
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <h1>Coupons</h1>
      <ErrorText error={error} />
      <Card>
        <table>
          <thead><tr><th>Code</th><th>Offer</th><th>Used</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{coupons.map((c) => (
            <tr key={c.id}>
              <td>{c.code}</td>
              <td>{offer(c)}{c.minOrderPaise > 0 && `, min ${rupees(c.minOrderPaise)}`}{c.firstOrderOnly && ', first order'}</td>
              <td>{c.usedCount}{c.totalLimit ? ` / ${c.totalLimit}` : ''}{stats[c.id] && ` (${stats[c.id]!.redeemed} redeemed, ${rupees(stats[c.id]!.discountPaise)} given)`}</td>
              <td>{c.status}{c.endsAt && `, ends ${new Date(c.endsAt).toLocaleDateString('en-IN')}`}</td>
              <td className="row">
                <Button variant="secondary" onClick={() => void patch(c.id, c.status === 'active' ? 'paused' : 'active')}>{c.status === 'active' ? 'Pause' : 'Resume'}</Button>
                <Button variant="secondary" onClick={() => void showStats(c.id)}>Stats</Button>
                <Button variant="danger" onClick={() => void archive(c.id)}>Archive</Button>
              </td>
            </tr>
          ))}</tbody>
        </table>
        {!coupons.length && <p>No coupons yet.</p>}
      </Card>
      <Card title="New coupon">
        <form onSubmit={create}>
          <div className="row">
            <Field label="Code" required pattern="[A-Za-z0-9]{3,20}" value={f.code} onChange={set('code')} />
            <Select label="Type" value={f.kind} onChange={set('kind')}>
              <option value="flat">Flat amount</option><option value="percent">Percent</option><option value="free_delivery">Free delivery</option>
            </Select>
            {f.kind !== 'free_delivery' && <Field label={f.kind === 'flat' ? 'Amount (₹)' : 'Percent'} required type="number" min="0" step="any" value={f.value} onChange={set('value')} />}
            {f.kind === 'percent' && <Field label="Max discount (₹)" type="number" min="0" step="any" value={f.maxDiscount} onChange={set('maxDiscount')} />}
          </div>
          <div className="row">
            <Field label="Min order (₹)" type="number" min="0" step="any" value={f.minOrder} onChange={set('minOrder')} />
            <Field label="Total uses" type="number" min="1" value={f.totalLimit} onChange={set('totalLimit')} />
            <Field label="Uses per customer" required type="number" min="1" value={f.perCustomer} onChange={set('perCustomer')} />
            <Field label="Ends" type="datetime-local" value={f.endsAt} onChange={set('endsAt')} />
          </div>
          <label><input type="checkbox" checked={f.firstOrderOnly} onChange={(e) => setF({ ...f, firstOrderOnly: e.target.checked })} /> First order only</label>
          <Button type="submit">Create coupon</Button>
        </form>
      </Card>
    </>
  );
}
