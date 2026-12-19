import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText } from '@airtribe/ui';
import { useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Job = Schemas['FakeDeliveryJob'];
type Action = 'assign' | 'arrive' | 'pickup' | 'deliver' | 'fail';
/** The next moves the fake partner allows from each status. */
const NEXT: Partial<Record<Job['status'], Action[]>> = {
  requested: ['assign', 'fail'], assigned: ['arrive', 'pickup', 'fail'], arrived_pickup: ['pickup', 'fail'], picked_up: ['deliver', 'fail'],
};

/** Platform admin: play the delivery partner for demos and tests (LLD 8). */
export function FakeDelivery() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = async () => { const { data, error } = await api.GET('/v1/platform/fake-3pl/jobs'); if (data) setJobs(data.items); else setError(message(error)); };
  useEffect(() => { void load(); const t = setInterval(() => void load(), 10_000); return () => clearInterval(t); }, []);

  async function drive(partnerJobId: string, action: Action) {
    const { error } = await api.POST('/v1/platform/fake-3pl/jobs/{partnerJobId}/{action}', { params: { path: { partnerJobId, action } }, body: {} });
    if (error) setError(message(error)); else await load();
  }

  return (
    <>
      <h1>Fake delivery partner</h1>
      <p>Jobs booked with the fake 3PL. Move them along here; orders pick the change up within 30 seconds.</p>
      <ErrorText error={error} />
      {jobs.length === 0 && <p>No jobs yet.</p>}
      {jobs.map((j) => (
        <Card key={j.partnerJobId} title={`${j.pickup.name} → ${j.drop.address}`} actions={(NEXT[j.status] ?? []).map((a) => (
          <Button key={a} variant={a === 'fail' ? 'danger' : 'secondary'} onClick={() => void drive(j.partnerJobId, a)}>{a}</Button>
        ))}>
          <p>{j.status.replace('_', ' ')}{j.reason && ` (${j.reason})`} · ref {j.clientRef}{j.codAmountPaise > 0 && ' · cash on delivery'} · updated {new Date(j.updatedAt).toLocaleTimeString()}</p>
        </Card>
      ))}
    </>
  );
}
