import type { Schemas } from '@airtribe/api-client';

type Outlet = Schemas['Outlet'];
import { Button, Card, ErrorText, Field } from '@airtribe/ui';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { api, message } from '../api.js';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Zone = { id: string; name?: string | null; area: { type: 'Polygon'; coordinates: [number, number][][] }; feeRule: { basePaise: number }; priority: number };

/** One outlet (T20): status, opening hours and delivery zones drawn on a map. */
export function OutletDetail({ id }: { id: string }) {
  const [outlet, setOutlet] = useState<Outlet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    const { data, error } = await api.GET('/v1/admin/outlets');
    const o = data?.items.find((x) => x.id === id);
    if (o) setOutlet(o); else setError(error ? message(error) : 'Outlet not found');
  };
  useEffect(() => { void load(); }, [id]);
  if (!outlet) return <ErrorText error={error} />;

  const setStatus = async (status: Outlet['status']) => {
    const { error } = await api.PUT('/v1/outlet/{outletId}/status', { params: { path: { outletId: id } }, body: { status } });
    if (error) setError(message(error)); else await load();
  };
  return (
    <>
      <p><a href="#/outlets">← Outlets</a></p>
      <h1>{outlet.name}</h1>
      <ErrorText error={error} />
      <Card title={`Status: ${outlet.status}`} actions={
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          {(['open', 'paused', 'closed'] as const).map((s) => <Button key={s} variant={outlet.status === s ? 'primary' : 'secondary'} onClick={() => setStatus(s)}>{s[0]!.toUpperCase() + s.slice(1)}</Button>)}
        </div>}>
        <p>{outlet.address}</p>
      </Card>
      <Hours id={id} onError={setError} />
      <Zones outlet={outlet} onError={setError} />
    </>
  );
}

/** One slot per day; closing at or before opening runs past midnight. The API keeps up to 4 slots a day. */
function Hours({ id, onError }: { id: string; onError: (e: string) => void }) {
  const [rows, setRows] = useState(DAYS.map((_, weekday) => ({ weekday, open: true, opens: '11:00', closes: '23:00' })));
  const [saved, setSaved] = useState(false);
  async function save() {
    const hours = rows.filter((r) => r.open).map(({ weekday, opens, closes }) => ({ weekday, opens, closes }));
    const { error } = await api.PUT('/v1/admin/outlets/{outletId}/hours', { params: { path: { outletId: id } }, body: { hours } });
    if (error) onError(message(error)); else setSaved(true);
  }
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => { setSaved(false); setRows(rows.map((r, j) => (i === j ? { ...r, ...patch } : r))); };
  return (
    <Card title="Opening hours (IST)" actions={<Button onClick={save}>{saved ? 'Saved' : 'Save hours'}</Button>}>
      <table>
        <tbody>{rows.map((r, i) => (
          <tr key={r.weekday}>
            <td><label><input type="checkbox" checked={r.open} onChange={(e) => set(i, { open: e.target.checked })} /> {DAYS[r.weekday]}</label></td>
            <td><Field label="Opens" type="time" disabled={!r.open} value={r.opens} onChange={(e) => set(i, { opens: e.target.value })} /></td>
            <td><Field label="Closes" type="time" disabled={!r.open} value={r.closes} onChange={(e) => set(i, { closes: e.target.value })} /></td>
          </tr>
        ))}</tbody>
      </table>
      <small>Hours are not loaded back from the server yet, so saving replaces whatever was set before.</small>
    </Card>
  );
}

/** Click the map to place corners, then save. Existing zones are shown in grey. */
function Zones({ outlet, onError }: { outlet: Outlet; onError: (e: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [points, setPoints] = useState<[number, number][]>([]); // [lat, lng]
  const [fee, setFee] = useState({ base: '30', perKm: '8', includedKm: '2', priority: '0', name: '' });

  const load = async () => {
    const { data, error } = await api.GET('/v1/admin/outlets/{outletId}/zones', { params: { path: { outletId: outlet.id } } });
    if (data) setZones(data.items as unknown as Zone[]); else onError(message(error));
  };
  useEffect(() => { void load(); }, [outlet.id]);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current).setView([outlet.location.lat, outlet.location.lng], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m);
    L.circleMarker([outlet.location.lat, outlet.location.lng], { radius: 7, color: '#c2410c' }).addTo(m).bindTooltip(outlet.name);
    m.on('click', (e: L.LeafletMouseEvent) => setPoints((p) => [...p, [e.latlng.lat, e.latlng.lng]]));
    layers.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, [outlet.id]);

  useEffect(() => {
    const g = layers.current;
    if (!g) return;
    g.clearLayers();
    for (const z of zones) L.polygon(z.area.coordinates[0]!.map(([lng, lat]) => [lat, lng] as [number, number]), { color: '#57534e', weight: 1 }).addTo(g).bindTooltip(z.name ?? 'Zone');
    if (points.length) L.polygon(points, { color: '#c2410c' }).addTo(g);
  }, [zones, points]);

  async function save() {
    const ring = points.map(([lat, lng]) => [lng, lat] as [number, number]);
    const { error } = await api.POST('/v1/admin/outlets/{outletId}/zones', {
      params: { path: { outletId: outlet.id } },
      body: {
        name: fee.name || null,
        area: { type: 'Polygon', coordinates: [[...ring, ring[0]!]] },
        feeRule: { basePaise: Math.round(Number(fee.base) * 100), perKmPaise: Math.round(Number(fee.perKm) * 100), includedKm: Number(fee.includedKm), freeAbovePaise: null },
        minOrderPaise: 0,
        priority: Number(fee.priority),
      },
    });
    if (error) return onError(message(error));
    setPoints([]);
    await load();
  }
  const remove = async (zoneId: string) => {
    const { error } = await api.DELETE('/v1/admin/outlets/{outletId}/zones/{zoneId}', { params: { path: { outletId: outlet.id, zoneId } } });
    if (error) onError(message(error)); else await load();
  };
  const set = (k: keyof typeof fee) => (e: { target: { value: string } }) => setFee({ ...fee, [k]: e.target.value });

  return (
    <Card title="Delivery zones">
      <div ref={el} style={{ height: 380, borderRadius: 8, marginBottom: '.75rem' }} role="application" aria-label="Map: click to add zone corners" />
      <p>{points.length ? `${points.length} corners placed.` : 'Click the map to place the corners of a new zone.'}</p>
      <div className="row">
        <Field label="Zone name" value={fee.name} onChange={set('name')} />
        <Field label="Base fee (₹)" type="number" min="0" value={fee.base} onChange={set('base')} />
        <Field label="Per km (₹)" type="number" min="0" value={fee.perKm} onChange={set('perKm')} />
        <Field label="Included km" type="number" min="0" value={fee.includedKm} onChange={set('includedKm')} />
        <Field label="Priority" type="number" value={fee.priority} onChange={set('priority')} />
      </div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <Button disabled={points.length < 3} onClick={save}>Save zone</Button>
        <Button variant="secondary" disabled={!points.length} onClick={() => setPoints((p) => p.slice(0, -1))}>Undo corner</Button>
        <Button variant="secondary" disabled={!points.length} onClick={() => setPoints([])}>Clear</Button>
      </div>
      <ul>{zones.map((z) => <li key={z.id}>{z.name ?? 'Zone'} · base ₹{z.feeRule.basePaise / 100} · priority {z.priority} <Button variant="danger" onClick={() => remove(z.id)}>Delete</Button></li>)}</ul>
    </Card>
  );
}
