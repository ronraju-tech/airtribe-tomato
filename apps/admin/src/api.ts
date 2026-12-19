import { createStaffSession } from '@airtribe/ui/session';

export { message, type Session } from '@airtribe/ui/session';
export const { api, getSession, onSession, setSession, refresh } = createStaffSession('airtribe.admin.refresh');
