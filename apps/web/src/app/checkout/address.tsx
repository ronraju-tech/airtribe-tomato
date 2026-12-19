'use client';
import type { Address } from '@airtribe/contracts';
import { useState, type FormEvent } from 'react';
import { api } from '../../lib/api';

/** Saved addresses to pick from, and a form to add one (GET/POST /v1/store/me/addresses). */
export function AddressPicker({ addresses, selected, onSelect, onAdded }: { addresses: Address[]; selected: string | null; onSelect: (id: string) => void; onAdded: (a: Address) => void }) {
  const [adding, setAdding] = useState(addresses.length === 0);
  const [loc, setLoc] = useState<{ lat: string; lng: string }>({ lat: '', lng: '' });
  const [error, setError] = useState<string | null>(null);

  function locate() {
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => setLoc({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }),
      () => setError('Could not get your location. You can type the coordinates instead.'),
    );
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const a = await api<Address>('store/me/addresses', { body: {
        label: f.get('label') || undefined, line1: f.get('line1'), landmark: f.get('landmark') || undefined, pincode: f.get('pincode') || undefined,
        location: { lat: Number(loc.lat), lng: Number(loc.lng) },
      } });
      onAdded(a);
      setAdding(false);
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <div>
      {addresses.length > 0 && (
        <fieldset>
          <legend>Deliver to</legend>
          {addresses.map((a) => (
            <label key={a.id} className="address"><input type="radio" name="address" checked={selected === a.id} onChange={() => onSelect(a.id)} />
              <span>{a.label && <strong>{a.label}: </strong>}{a.line1}{a.landmark ? `, ${a.landmark}` : ''}{a.pincode ? ` ${a.pincode}` : ''}</span>
            </label>
          ))}
          {!adding && <button type="button" className="link" onClick={() => setAdding(true)}>Add a new address</button>}
        </fieldset>
      )}
      {adding && (
        <form className="step nested" onSubmit={save}>
          <h3>New address</h3>
          <label>House, street and area<input name="line1" required maxLength={300} autoComplete="street-address" /></label>
          <label>Landmark (optional)<input name="landmark" maxLength={200} /></label>
          <label>PIN code (optional)<input name="pincode" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} autoComplete="postal-code" /></label>
          <label>Label (optional)<input name="label" maxLength={40} placeholder="Home" /></label>
          <div className="loc">
            <button type="button" className="add" onClick={locate}>Use my current location</button>
            <label>Latitude<input required inputMode="decimal" value={loc.lat} onChange={(e) => setLoc({ ...loc, lat: e.target.value })} pattern="-?[0-9]{1,2}(\.[0-9]+)?" /></label>
            <label>Longitude<input required inputMode="decimal" value={loc.lng} onChange={(e) => setLoc({ ...loc, lng: e.target.value })} pattern="-?[0-9]{1,3}(\.[0-9]+)?" /></label>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="cta">Save address</button>
        </form>
      )}
    </div>
  );
}
