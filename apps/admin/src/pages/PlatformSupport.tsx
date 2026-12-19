import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select } from '@airtribe/ui';
import { useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Stuck = Schemas['StuckOrder'];
type Target = Schemas['ForceStatusRequest']['status'];

const rupees = (p: number) => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
const yesterdayIst = () => new Date(Date.now() + 330 * 60_000 - 86_400_000).toISOString().slice(0, 10);

/** Gateway settlements for one IST day against our payments (T50). */
function Reconciliation() {
  const [date, setDate] = useState(yesterdayIst);
  const [r, setR] = useState<Schemas['Reconciliation'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api.GET('/v1/platform/reconciliation', { params: { query: { date } } }).then(({ data, error }) => { setR(data ?? null); setError(error ? message(error) : null); });
  }, [date]);
  return (
    <Card title="Settlement reconciliation">
      <Field label="Settled on (IST)" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      <ErrorText error={error} />
      {r && (
        <>
          <p>{r.matched} of {r.lines} lines matched. Settled {rupees(r.settledPaise)}, gateway fees {rupees(r.feePaise)}. The job runs at 06:00 IST for the day before.</p>
          {!!r.mismatches.length && (
            <table>
              <thead><tr><th>Line</th><th>Type</th><th>Amount</th><th>Problem</th><th>Brand</th></tr></thead>
              <tbody>{r.mismatches.map((m) => (
                <tr key={m.kind + m.providerEntityId}><td><code>{m.providerEntityId}</code></td><td>{m.kind}</td><td>{rupees(m.amountPaise)}</td><td>{m.reason}</td><td>{m.brandName ?? '?'}</td></tr>
              ))}</tbody>
            </table>
          )}
          {!!r.unsettled.length && (
            <>
              <h3>Paid but not settled after two days</h3>
              <table>
                <thead><tr><th>Brand</th><th>Order</th><th>Amount</th><th>Captured</th></tr></thead>
                <tbody>{r.unsettled.map((u) => (
                  <tr key={u.paymentId}><td>{u.brandName}</td><td><code>{u.orderId.slice(-8)}</code></td><td>{rupees(u.amountPaise)}</td><td>{new Date(u.capturedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td></tr>
                ))}</tbody>
              </table>
            </>
          )}
        </>
      )}
    </Card>
  );
}

/** Platform support: stuck orders with a force-status override, dead-letter replay and reconciliation (LLD 4.6, 8.3). */
export function PlatformSupport({ admin }: { admin: boolean }) {
  const [stuck, setStuck] = useState<Stuck[] | null>(null);
  const [dead, setDead] = useState<Schemas['DeadJob'][]>([]);
  const [force, setForce] = useState<{ id: string; status: Target; reason: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    const s = await api.GET('/v1/platform/stuck-orders');
    if (s.data) setStuck(s.data.items); else setError(message(s.error));
    if (admin) { const d = await api.GET('/v1/platform/dead-jobs'); if (d.data) setDead(d.data.items); }
  };
  useEffect(() => { void load(); const t = setInterval(() => void load(), 30_000); return () => clearInterval(t); }, []);

  async function submitForce() {
    const { error } = await api.POST('/v1/platform/orders/{orderId}/force-status', { params: { path: { orderId: force!.id } }, body: { status: force!.status, reason: force!.reason } });
    if (error) return setError(message(error));
    setForce(null); setError(null); void load();
  }
  async function replay(id: string) {
    const { error } = await api.POST('/v1/platform/dead-jobs/{jobId}/replay', { params: { path: { jobId: id } } });
    if (error) setError(message(error)); else void load();
  }
  const ends = (o: Stuck): Target[] => ['CANCELLED', o.type === 'delivery' ? 'DELIVERED' : 'COMPLETED'];

  return (
    <>
      <h1>Support</h1>
      <ErrorText error={error} />
      <Card title="Stuck orders">
        {stuck === null ? <p>Loading…</p> : !stuck.length ? <p>No stuck orders.</p> : (
          <table>
            <thead><tr><th>Brand</th><th>Order</th><th>Status</th><th>Stuck for</th><th /></tr></thead>
            <tbody>{stuck.map((o) => (
              <tr key={o.id}>
                <td>{o.brandName}</td><td>{o.number} ({o.type})</td><td>{o.status}</td><td>{o.minutes} min</td>
                <td>{force?.id === o.id ? (
                  <div className="row">
                    <Select label="Move to" value={force.status} onChange={(e) => setForce({ ...force, status: e.target.value as Target })}>
                      {ends(o).map((t) => <option key={t} value={t}>{t.toLowerCase()}</option>)}
                    </Select>
                    <Field label="Reason (logged)" required minLength={5} value={force.reason} onChange={(e) => setForce({ ...force, reason: e.target.value })} />
                    <Button variant="danger" disabled={force.reason.trim().length < 5} onClick={() => void submitForce()}>Confirm</Button>
                    <Button variant="secondary" onClick={() => setForce(null)}>Cancel</Button>
                  </div>
                ) : <Button variant="secondary" onClick={() => setForce({ id: o.id, status: 'CANCELLED', reason: '' })}>Force status</Button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p>Cancelling refunds online payments the usual way. Every override is logged with your name and reason.</p>
      </Card>
      {admin && (
        <Card title="Failed jobs">
          {!dead.length ? <p>No failed jobs.</p> : (
            <table>
              <thead><tr><th>Job</th><th>Handler</th><th>Tries</th><th>Last error</th><th>Failed at</th><th /></tr></thead>
              <tbody>{dead.map((j) => (
                <tr key={j.id}>
                  <td><code>{j.id}</code></td><td>{j.handler}</td><td>{j.attempts}</td><td>{j.lastError?.slice(0, 120)}</td>
                  <td>{new Date(j.deadAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
                  <td><Button variant="secondary" onClick={() => void replay(j.id)}>Retry</Button></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </Card>
      )}
      <Reconciliation />
    </>
  );
}
