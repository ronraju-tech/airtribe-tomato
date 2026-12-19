/** Paths the browser may reach through /api: the store API and customer login, nothing staff-only. */
export function allowedPath(path: string): boolean {
  return /^store\/[\w\-/]+$/.test(path) || /^auth\/(otp|verify|logout)$/.test(path);
}

/** Headers that tell the API which brand this site is: X-Brand-Id for one-brand deploys, else the visitor's host. */
export function brandHeaders(host: string | null): Record<string, string> {
  const brandId = process.env.STORE_BRAND_ID;
  return brandId ? { 'x-brand-id': brandId } : { 'x-forwarded-host': host ?? '' };
}
