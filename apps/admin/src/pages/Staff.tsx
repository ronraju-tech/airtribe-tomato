import type { Schemas } from '@airtribe/api-client';
import { Button, Card, ErrorText, Field, Select } from '@airtribe/ui';
import { type FormEvent, useEffect, useState } from 'react';
import { api, message } from '../api.js';

type Member = Schemas['StaffMember'];
type Grant = Schemas['BrandRoleGrant'];
const ROLE_LABELS: Record<Grant['role'], string> = { brand_owner: 'Owner', brand_manager: 'Manager', outlet_manager: 'Outlet manager', outlet_staff: 'Outlet staff' };
const isOutletRole = (r: string) => r === 'outlet_manager' || r === 'outlet_staff';

/** Staff list, add form and one role per person, for brand owners (T43). */
export function Staff() {
  const [staff, setStaff] = useState<Member[]>([]);
  const [outlets, setOutlets] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const empty = { name: '', email: '', phone: '+91', password: '', role: 'outlet_staff' as Grant['role'], outletId: '' };
  const [f, setF] = useState(empty);
  const load = async () => { const { data, error } = await api.GET('/v1/admin/staff'); if (data) setStaff(data.items); else setError(message(error)); };
  useEffect(() => {
    void load();
    void api.GET('/v1/admin/outlets').then(({ data }) => data && setOutlets(data.items));
  }, []);

  const grantOf = (role: Grant['role'], outletId: string): Grant => (isOutletRole(role) ? { role: role as 'outlet_staff', outletId } : { role: role as 'brand_manager' });
  async function create(e: FormEvent) {
    e.preventDefault();
    const { error } = await api.POST('/v1/admin/staff', { body: { name: f.name, email: f.email, phone: f.phone, password: f.password, roles: [grantOf(f.role, f.outletId)] } });
    if (error) return setError(message(error));
    setF(empty); setError(null); void load();
  }
  async function setRoles(id: string, roles: Grant[]) {
    const { error } = await api.PUT('/v1/admin/staff/{staffId}/roles', { params: { path: { staffId: id } }, body: { roles } });
    if (error) setError(message(error)); else void load();
  }

  const outletName = (id: string | null) => outlets.find((o) => o.id === id)?.name ?? '';
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <h1>Staff</h1>
      <ErrorText error={error} />
      <Card>
        <table>
          <thead><tr><th>Name</th><th>Login</th><th>Roles</th><th /></tr></thead>
          <tbody>{staff.map((m) => (
            <tr key={m.id}>
              <td>{m.name}{m.status === 'disabled' && ' (disabled)'}</td>
              <td>{m.email}<br />{m.phone}</td>
              <td>{m.roles.map((r) => `${ROLE_LABELS[r.role as Grant['role']] ?? r.role}${r.outletId ? `, ${outletName(r.outletId)}` : ''}`).join('; ')}</td>
              <td><Button variant="danger" onClick={() => void setRoles(m.id, [])}>Remove from brand</Button></td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <Card title="Add staff">
        <form onSubmit={create}>
          <div className="row">
            <Field label="Name" required value={f.name} onChange={set('name')} />
            <Field label="Email" required type="email" value={f.email} onChange={set('email')} />
            <Field label="Phone (for the login OTP)" required pattern="\+91[6-9][0-9]{9}" value={f.phone} onChange={set('phone')} />
            <Field label="Temporary password" required type="password" minLength={10} autoComplete="new-password" value={f.password} onChange={set('password')} />
          </div>
          <div className="row">
            <Select label="Role" value={f.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            {isOutletRole(f.role) && (
              <Select label="Outlet" required value={f.outletId} onChange={set('outletId')}>
                <option value="">Choose…</option>
                {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
            )}
          </div>
          <Button type="submit">Add staff</Button>
        </form>
      </Card>
    </>
  );
}
