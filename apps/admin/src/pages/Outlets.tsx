import type { Schemas } from '@airtribe/api-client';

type Outlet = Schemas['Outlet'];
import { Button, Card, ErrorText, Field } from '@airtribe/ui';
import { type FormEvent, useEffect, useState } from 'react';
import { api, message } from '../api.js';

/** Outlet list and onboarding form (T20). */
export function Outlets() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [error, setError] = useState<string | null>(null);
  const empty = { name: '', address: '', lat: '', lng: '', gstin: '', fssaiNo: '', phone: '' };
  const [f, setF] = useState(empty);
  const load = async () => { const { data, error } = await api.GET('/v1/admin/outlets'); if (data) setOutlets(data.items); else setError(message(error)); };
  useEffect(() => { void load(); }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await api.POST('/v1/admin/outlets', {
      body: { name: f.name, address: f.address, location: { lat: Number(f.lat), lng: Number(f.lng) }, gstin: f.gstin.toUpperCase(), fssaiNo: f.fssaiNo, ...(f.phone ? { phone: f.phone } : {}) },
    });
    if (!data) return setError(message(error));
    location.hash = `#/outlets/${data.id}`;
  }

  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <h1>Outlets</h1>
      <ErrorText error={error} />
      <Card>
        <table>
          <thead><tr><th>Outlet</th><th>Address</th><th>Status</th></tr></thead>
          <tbody>{outlets.map((o) => <tr key={o.id}><td><a href={`#/outlets/${o.id}`}>{o.name}</a></td><td>{o.address}</td><td>{o.status}</td></tr>)}</tbody>
        </table>
        {!outlets.length && <p>No outlets yet.</p>}
      </Card>
      <Card title="Add an outlet">
        <form onSubmit={create}>
          <div className="row">
            <Field label="Name" required value={f.name} onChange={set('name')} />
            <Field label="Phone" placeholder="+919812345678" value={f.phone} onChange={set('phone')} />
          </div>
          <Field label="Address" required value={f.address} onChange={set('address')} />
          <div className="row">
            <Field label="Latitude" required type="number" step="any" value={f.lat} onChange={set('lat')} />
            <Field label="Longitude" required type="number" step="any" value={f.lng} onChange={set('lng')} />
            <Field label="GSTIN" required value={f.gstin} onChange={set('gstin')} />
            <Field label="FSSAI licence" required pattern="\d{14}" value={f.fssaiNo} onChange={set('fssaiNo')} />
          </div>
          <Button type="submit">Create outlet</Button>
        </form>
      </Card>
    </>
  );
}
