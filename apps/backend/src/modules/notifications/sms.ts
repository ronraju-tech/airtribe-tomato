import { randomUUID } from 'node:crypto';
import { logger } from '../platform/platform.public.js';

/** SMS port (LLD 6.3). The MSG91 or Gupshup adapter needs an account and registered DLT templates; until then the fake is used everywhere. */
export interface SmsProvider {
  send(i: { to: string; dltTemplateId: string; senderId: string; vars: string[] }): Promise<{ messageId: string }>;
}

/** Keeps messages in memory for tests and logs them outside production. */
export class FakeSms implements SmsProvider {
  readonly sent: Array<{ to: string; dltTemplateId: string; vars: string[] }> = [];
  async send(i: { to: string; dltTemplateId: string; senderId: string; vars: string[] }) {
    this.sent.push(i);
    if (this.sent.length > 1000) this.sent.shift();
    if (process.env.NODE_ENV === 'development') logger.info({ template: i.dltTemplateId, vars: i.vars }, 'fake sms (dev only)');
    return { messageId: `fake-${randomUUID()}` };
  }
}
