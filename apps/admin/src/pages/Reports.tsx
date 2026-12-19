import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select, rupees } from '@airtribe/ui';
import { useEffect, useState } from 'react';
import { api, message } from '../api.js';

const REPORTS = { sales: 'Sales by day', hourly: 'Orders by hour', items: 'Items', coupons: 'Coupons', delivery: 'Delivery partners', repeat: 'Repeat customers' } as const;
type Report = keyof typeof REPORTS;
type Row = Record<string, string | number | null>;
const istDay = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const NAMES: Record<string, string> = { aovPaise: 'Avg order', codOrders: 'COD orders', repeatRateBp: 'Repeat rate (%)', avgAssignS: 'Avg assign (s)', avgDropS: 'Avg drop (s)', feePaise: 'Fees' };
const label = (k: string) => NAMES[k] ?? k.replace(/Paise$/, '').replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(' Bp', ' (%)').replace(/ S$/, ' (s)');
const show = (k: string, v: Row[string], outlets: Map<string, string>) =>
  v === null ? '–' : k.endsWith('Paise') ? rupees(Number(v)) : k.endsWith('Bp') ? (Number(v) / 100).toFixed(1) : k === 'outletId' ? (outlets.get(String(v)) ?? v) : v;

/** Brand reports with CSV download (T47, LLD 4.5). */
export function Reports() {
  const [report, setReport] = useState<Report>('sales');
  const [from, setFrom] = useState(istDay(new Date(Date.now() - 6 * 86_400_000)));
  const [to, setTo] = useState(istDay(new Date()));
  const [outletId, setOutletId] = useState('');
  const [outlets, setOutlets] = useState<Schemas['Outlet'][]>([]);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = { from, to, ...(outletId && { outletId }) };

  useEffect(() => { void api.GET('/v1/admin/outlets').then(({ data }) => data && setOutlets(data.items)); }, []);
  useEffect(() => {
    setRows(null);
    void api.GET(`/v1/admin/reports/${report}`, { params: { query } }).then(({ data, error }) => {
      if (data) { setRows(data.items as Row[]); setError(null); } else setError(message(error));
    });
  }, [report, from, to, outletId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function download() {
    const { data, error } = await api.GET(`/v1/admin/reports/${report}`, { params: { query: { ...query, format: 'csv' } }, parseAs: 'text' });
    if (typeof data !== 'string') return setError(message(error));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }));
    a.download = `${report}-${from}-${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const names = new Map(outlets.map((o) => [o.id, o.name]));
  const cols = rows?.[0] ? Object.keys(rows[0]) : [];
  return (
    <>
      <h1>Reports</h1>
      <ErrorText error={error} />
      <Card>
        <div className="row">
          <Select label="Report" value={report} onChange={(e) => setReport(e.target.value as Report)}>
            {Object.entries(REPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Field label="From" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          <Field label="To" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          <Select label="Outlet" value={outletId} onChange={(e) => setOutletId(e.target.value)}>
            <option value="">All outlets</option>
            {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <Button variant="secondary" onClick={() => void download()}>Download CSV</Button>
        </div>
        <p>Days are IST. Sales count delivered and completed orders.</p>
      </Card>
      <Card title={REPORTS[report]}>
        {rows === null ? <p>Loading…</p> : !rows.length ? <p>No data for these dates.</p> : (
          <table>
            <thead><tr>{cols.filter((c) => c !== 'itemId' && c !== 'couponId').map((c) => <th key={c}>{c === 'outletId' ? 'Outlet' : label(c)}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}>{cols.filter((c) => c !== 'itemId' && c !== 'couponId').map((c) => <td key={c}>{show(c, r[c] ?? null, names)}</td>)}</tr>
            ))}</tbody>
          </table>
        )}
      </Card>
    </>
  );
}
