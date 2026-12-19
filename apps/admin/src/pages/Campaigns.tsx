import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select } from '@airtribe/ui';
import { type FormEvent, useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Segment = Schemas['Segment'];
type Campaign = Schemas['Campaign'];

/** Segments and campaigns (T47, LLD 6.3). Sends go out 9 AM to 9 PM IST only. */
export function Campaigns() {
  const [segments, setSegments] = useState<Segment[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [coupons, setCoupons] = useState<Schemas['Coupon'][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [seg, setSeg] = useState({ name: '', minOrders: '', inactiveDays: '' });
  const emptyCampaign = { name: '', segmentId: '', channel: 'push' as Campaign['channel'], message: '', couponId: '', when: '' };
  const [c, setC] = useState(emptyCampaign);

  const load = async () => {
    const [s, k] = await Promise.all([api.GET('/v1/admin/segments'), api.GET('/v1/admin/campaigns')]);
    if (s.data) setSegments(s.data.items); else setError(message(s.error));
    if (k.data) setCampaigns(k.data.items); else setError(message(k.error));
  };
  useEffect(() => {
    void load();
    void api.GET('/v1/admin/coupons').then(({ data }) => data && setCoupons(data.items.filter((x) => x.status === 'active')));
  }, []);
  const done = (err: unknown) => { if (err) setError(message(err)); else { setError(null); void load(); } };

  async function preview(id: string) {
    const { data, error } = await api.GET('/v1/admin/segments/{segmentId}/preview', { params: { path: { segmentId: id } } });
    if (data) setCounts({ ...counts, [id]: data.count }); else setError(message(error));
  }
  async function createSegment(e: FormEvent) {
    e.preventDefault();
    const rules = { ...(seg.minOrders && { minOrders: Number(seg.minOrders) }), ...(seg.inactiveDays && { inactiveDays: Number(seg.inactiveDays) }) };
    const { error } = await api.POST('/v1/admin/segments', { body: { name: seg.name, rules } });
    if (!error) setSeg({ name: '', minOrders: '', inactiveDays: '' });
    done(error);
  }
  async function createCampaign(e: FormEvent) {
    e.preventDefault();
    const { error } = await api.POST('/v1/admin/campaigns', {
      body: { name: c.name, segmentId: c.segmentId, channel: c.channel, vars: { message: c.message }, ...(c.couponId && { couponId: c.couponId }) },
    });
    if (!error) setC(emptyCampaign);
    done(error);
  }
  const path = (id: string) => ({ params: { path: { campaignId: id } } });
  const schedule = async (id: string, when: string) =>
    done((await api.POST('/v1/admin/campaigns/{campaignId}/schedule', { ...path(id), body: when ? { scheduledAt: new Date(when).toISOString() } : {} })).error);
  const cancel = async (id: string) => done((await api.POST('/v1/admin/campaigns/{campaignId}/cancel', path(id))).error);
  const remove = async (id: string) => done((await api.DELETE('/v1/admin/campaigns/{campaignId}', path(id))).error);

  const rules = (s: Segment) => [s.rules.minOrders && `${s.rules.minOrders}+ orders`, s.rules.inactiveDays && `no order in ${s.rules.inactiveDays} days`].filter(Boolean).join(', ') || 'Everyone opted in';
  const segName = new Map(segments.map((s) => [s.id, s.name]));
  return (
    <>
      <h1>Campaigns</h1>
      <ErrorText error={error} />
      <Card title="Campaigns">
        <table>
          <thead><tr><th>Name</th><th>Segment</th><th>Channel</th><th>Status</th><th>Targeted</th><th>Sent</th><th>Delivered</th><th>Skipped</th><th>Actions</th></tr></thead>
          <tbody>{campaigns.map((k) => (
            <tr key={k.id}>
              <td>{k.name}</td><td>{segName.get(k.segmentId) ?? '–'}</td><td>{k.channel === 'sms' ? 'SMS' : 'Push'}</td>
              <td>{k.status}{k.scheduledAt && k.status === 'scheduled' && `, ${new Date(k.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`}</td>
              <td>{k.stats.targeted}</td><td>{k.stats.sent}</td><td>{k.channel === 'sms' ? k.stats.delivered : '–'}</td><td>{k.stats.skipped}</td>
              <td className="row">
                {k.status === 'draft' && <ScheduleButton onSchedule={(when) => void schedule(k.id, when)} />}
                {k.status === 'draft' && <Button variant="danger" onClick={() => void remove(k.id)}>Delete</Button>}
                {(k.status === 'scheduled' || k.status === 'sending') && <Button variant="danger" onClick={() => void cancel(k.id)}>Cancel</Button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
        {!campaigns.length && <p>No campaigns yet.</p>}
      </Card>
      <Card title="New campaign">
        <form onSubmit={createCampaign}>
          <div className="row">
            <Field label="Name" required value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
            <Select label="Segment" required value={c.segmentId} onChange={(e) => setC({ ...c, segmentId: e.target.value })}>
              <option value="">Choose…</option>
              {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
            <Select label="Channel" value={c.channel} onChange={(e) => setC({ ...c, channel: e.target.value as Campaign['channel'] })}>
              <option value="push">Push</option><option value="sms">SMS</option>
            </Select>
            <Select label="Coupon" value={c.couponId} onChange={(e) => setC({ ...c, couponId: e.target.value })}>
              <option value="">None</option>
              {coupons.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
            </Select>
          </div>
          <Field label="Message" required maxLength={160} value={c.message} onChange={(e) => setC({ ...c, message: e.target.value })}
            hint={c.channel === 'sms' ? 'SMS uses the registered promo template; your text fills its message slot.' : undefined} />
          <Button type="submit">Save draft</Button>
        </form>
      </Card>
      <Card title="Segments">
        <table>
          <thead><tr><th>Name</th><th>Rules</th><th>Reach</th><th /></tr></thead>
          <tbody>{segments.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td><td>{rules(s)}</td><td>{counts[s.id] ?? ''}</td>
              <td><Button variant="secondary" onClick={() => void preview(s.id)}>Count customers</Button></td>
            </tr>
          ))}</tbody>
        </table>
        <form onSubmit={createSegment}>
          <div className="row">
            <Field label="Segment name" required value={seg.name} onChange={(e) => setSeg({ ...seg, name: e.target.value })} />
            <Field label="At least N orders" type="number" min="0" value={seg.minOrders} onChange={(e) => setSeg({ ...seg, minOrders: e.target.value })} />
            <Field label="No order in N days" type="number" min="1" value={seg.inactiveDays} onChange={(e) => setSeg({ ...seg, inactiveDays: e.target.value })} />
            <Button type="submit">Add segment</Button>
          </div>
        </form>
        <p>Segments only reach customers who agreed to marketing messages.</p>
      </Card>
    </>
  );
}

function ScheduleButton({ onSchedule }: { onSchedule: (when: string) => void }) {
  const [when, setWhen] = useState('');
  return (
    <>
      <input type="datetime-local" aria-label="Send at" value={when} onChange={(e) => setWhen(e.target.value)} />
      <Button onClick={() => onSchedule(when)}>{when ? 'Schedule' : 'Send now'}</Button>
    </>
  );
}
