import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ExpoConfig } from 'expo/config';

/** Per-brand builds (LLD 2): BRAND names a file in brands/, default demo. */
export type Brand = { slug: string; name: string; brandId: string; outletId: string; apiUrl: string; bundleId: string; androidPackage: string; primaryColor: string };
const brand: Brand = JSON.parse(readFileSync(join(__dirname, '../../brands', `${process.env.BRAND ?? 'demo'}.json`), 'utf8'));

export default (): ExpoConfig => ({
  name: brand.name,
  slug: brand.slug,
  scheme: brand.slug,
  version: '1.0.0',
  orientation: 'portrait',
  ios: { bundleIdentifier: brand.bundleId },
  android: { package: brand.androidPackage },
  plugins: ['expo-status-bar', 'expo-secure-store', 'expo-notifications'],
  extra: { brand },
});
