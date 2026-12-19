'use client';
import type { Customer } from '@airtribe/contracts';
import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../../lib/api';

function deviceId() {
  let id = localStorage.getItem('airtribe.device');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('airtribe.device', id); }
  return id;
}

/** Phone number, then the 6-digit code sent to it (POST /v1/auth/otp, /v1/auth/verify). */
export function Login({ onDone }: { onDone: (c: Customer) => void }) {
  const [phone, setPhone] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e: FormEvent, step: () => Promise<void>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await step(); } catch (err) { setError(err instanceof ApiError && err.code === 'OTP_INVALID' ? 'That code is wrong or has expired.' : err instanceof ApiError && err.code === 'RATE_LIMITED' ? 'Too many codes asked for. Please wait a few minutes.' : (err as Error).message); }
    setBusy(false);
  }

  if (!requestId) {
    return (
      <form className="step" onSubmit={(e) => run(e, async () => setRequestId((await api<{ requestId: string }>('auth/otp', { body: { phone: `+91${phone}` } })).requestId))}>
        <h2>Sign in to order</h2>
        <label>Mobile number
          <span className="phone"><span aria-hidden="true">+91</span><input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} required inputMode="numeric" pattern="[6-9][0-9]{9}" title="10 digit Indian mobile number" autoComplete="tel-national" /></span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="cta" disabled={busy}>Send code</button>
      </form>
    );
  }
  return (
    <form className="step" onSubmit={(e) => run(e, async () => onDone((await api<{ customer: Customer }>('auth/verify', { body: { requestId, otp: (new FormData(e.target as HTMLFormElement)).get('otp'), deviceId: deviceId() } })).customer))}>
      <h2>Enter the code</h2>
      <p className="muted">We sent a 6-digit code to +91 {phone}. <button type="button" className="link" onClick={() => setRequestId(null)}>Change number</button></p>
      <label>Code<input name="otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" autoFocus /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="cta" disabled={busy}>Verify</button>
    </form>
  );
}
