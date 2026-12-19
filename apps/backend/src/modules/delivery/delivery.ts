import { FakeDelivery } from './fake.js';
import type { DeliveryProvider } from './ports.js';

/**
 * Partners by key. Only the fake exists until the first partner account (T36); real adapters register here
 * when their credentials are configured.
 */
let providers: Map<string, DeliveryProvider> | undefined;
export function deliveryProviders(): Map<string, DeliveryProvider> {
  return (providers ??= new Map<string, DeliveryProvider>([['fake', new FakeDelivery()]]));
}
export const deliveryProvider = (key: string) => deliveryProviders().get(key);
/** Tests swap the partner list. */
export const setDeliveryProviders = (list: DeliveryProvider[] | undefined) => { providers = list && new Map(list.map((p) => [p.key, p])); };
