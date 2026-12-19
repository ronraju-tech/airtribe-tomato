import { FakeSms, type SmsProvider } from './sms.js';

// shortcut: fake SMS until T40 picks a provider and DLT templates are registered; production must not start with it.
export const sms: SmsProvider & Partial<FakeSms> = new FakeSms();

export async function sendOtp(phone: string, otp: string) {
  await sms.send({ to: phone, dltTemplateId: 'otp', senderId: 'ATRIBE', vars: [otp] });
}
