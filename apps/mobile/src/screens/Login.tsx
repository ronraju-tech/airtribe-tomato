import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { api, message, setTokens } from '../session';
import { Button, ErrorText, Header, s } from '../ui';

/** Phone OTP sign-in (LLD 4.2). */
export function Login({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = `+91${phone.replace(/\D/g, '').slice(-10)}`;

  async function send() {
    setBusy(true);
    const { data, error } = await api.POST('/v1/auth/otp', { body: { phone: full } });
    setBusy(false);
    if (data) { setRequestId(data.requestId); setError(null); } else setError(message(error));
  }
  async function verify() {
    setBusy(true);
    const { data, error } = await api.POST('/v1/auth/verify', { body: { requestId: requestId!, otp, deviceId: 'mobile' } });
    setBusy(false);
    if (!data) return setError(message(error));
    await setTokens(data);
    onDone();
  }
  return (
    <>
      <Header title="Sign in" back={onBack} />
      <View style={{ padding: 16 }}>
        {!requestId ? (
          <>
            <Text style={s.name}>Mobile number</Text>
            <TextInput accessibilityLabel="Mobile number" style={s.input} keyboardType="phone-pad" autoComplete="tel" placeholder="98765 43210" value={phone} onChangeText={setPhone} maxLength={14} />
            <Button title="Send code" disabled={busy || phone.replace(/\D/g, '').length < 10} onPress={() => void send()} />
          </>
        ) : (
          <>
            <Text style={s.name}>Code sent to {full}</Text>
            <TextInput accessibilityLabel="Code" style={s.input} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} value={otp} onChangeText={setOtp} />
            <Button title="Verify" disabled={busy || otp.length !== 6} onPress={() => void verify()} />
            <Button secondary title="Change number" onPress={() => { setRequestId(null); setOtp(''); }} />
          </>
        )}
        <ErrorText error={error} />
      </View>
    </>
  );
}
