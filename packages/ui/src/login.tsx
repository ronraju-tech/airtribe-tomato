import { type FormEvent, useState } from 'react';
import { Button, Card, ErrorText, Field } from './index.js';
import { type createStaffSession, message } from './session.js';

/** Staff sign-in: password, then the OTP sent to the staff phone (LLD 7.1). */
export function StaffLogin({ title, session }: { title: string; session: Pick<ReturnType<typeof createStaffSession>, 'api' | 'setSession'> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (!requestId) {
      const { data, error } = await session.api.POST('/v1/auth/staff/login', { body: { email, password } });
      if (data) setRequestId(data.requestId); else setError(message(error));
    } else {
      const { data, error } = await session.api.POST('/v1/auth/staff/verify', { body: { requestId, otp } });
      if (data) session.setSession(data); else setError(message(error));
    }
    setBusy(false);
  }

  return (
    <div style={{ maxWidth: 380, margin: '10vh auto', padding: '0 1rem' }}>
      <h1>{title}</h1>
      <Card>
        <form onSubmit={submit}>
          {!requestId ? (
            <>
              <Field label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </>
          ) : (
            <Field label="Code sent to your phone" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={otp} onChange={(e) => setOtp(e.target.value)} />
          )}
          <ErrorText error={error} />
          <Button type="submit" disabled={busy}>{requestId ? 'Verify' : 'Continue'}</Button>
        </form>
      </Card>
    </div>
  );
}
