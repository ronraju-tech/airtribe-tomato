import { createStaffSession } from '@airtribe/ui/session';

export { message } from '@airtribe/ui/session';
export const { api, getSession, onSession, setSession, refresh } = createStaffSession('airtribe.console.refresh');
