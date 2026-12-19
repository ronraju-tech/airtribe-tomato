export const WEB = process.env.WEB_URL ?? 'http://localhost:3001';
export const CONSOLE = process.env.CONSOLE_URL ?? 'http://localhost:5175';
export const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:5174';
/** The demo seed's fixed OTP for demo staff and the demo customer (DEMO_STAFF_OTP on the API). */
export const OTP = process.env.DEMO_OTP ?? '123456';
export const STAFF_PASSWORD = process.env.SEED_STAFF_PASSWORD ?? 'smoke-pass-1';
export const OWNER = 'owner.spice-route@demo.airtribe.test';
/** Outlet manager of the outlet the web store points at; brand owners can watch the console but not run it. */
export const KITCHEN = 'manager.spice-route.indiranagar@demo.airtribe.test';
export const PLATFORM_ADMIN = 'admin@demo.airtribe.test';
