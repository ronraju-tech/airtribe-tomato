import { FakeCalls, FakePush, type CallProvider, type PushProvider } from './providers.js';
import { FakeSms, type SmsProvider } from './sms.js';

// shortcut: fakes until an SMS provider, FCM projects and an IVR vendor are set up (T40 open items); production must not start with them.
export const sms: SmsProvider & Partial<FakeSms> = new FakeSms();
export const push: PushProvider & Partial<FakePush> = new FakePush();
export const calls: CallProvider & Partial<FakeCalls> = new FakeCalls();

export async function sendOtp(phone: string, otp: string) {
  await sms.send({ to: phone, dltTemplateId: 'otp', senderId: 'ATRIBE', vars: [otp] });
}
