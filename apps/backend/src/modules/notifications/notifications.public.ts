import { sms } from './instances.js';

export { calls, push, sms } from './instances.js';
export { sendPush, sendSms, template } from './templates.js';

export async function sendOtp(phone: string, otp: string) {
  await sms.send({ to: phone, dltTemplateId: 'otp', senderId: 'ATRIBE', vars: [otp] });
}
