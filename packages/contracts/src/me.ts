import { Uuid } from './common.js';
import { LatLng } from './outlets.js';
import { z } from './zod.js';

/** PATCH /v1/store/me (LLD 4.3). Null clears name or email. */
export const MePatch = z
  .object({ name: z.string().trim().min(1).max(120).nullable(), email: z.email().nullable(), marketingConsent: z.boolean() })
  .partial()
  .openapi('MePatch');

const addressFields = {
  label: z.string().trim().max(40).nullable(),
  line1: z.string().trim().min(1).max(300),
  line2: z.string().trim().max(300).nullable(),
  landmark: z.string().trim().max(200).nullable(),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'PIN code is 6 digits').nullable(),
  location: LatLng,
};
export const AddressInput = z
  .object({ ...addressFields, label: addressFields.label.optional(), line2: addressFields.line2.optional(), landmark: addressFields.landmark.optional(), pincode: addressFields.pincode.optional() })
  .openapi('AddressInput');
export const AddressPatch = z.object(addressFields).partial().openapi('AddressPatch');
export const Address = z.object({ id: Uuid, ...addressFields }).openapi('Address');
export type Address = z.infer<typeof Address>;

export const DeviceRegistration = z.object({ token: z.string().min(8).max(4096), platform: z.enum(['android', 'ios', 'web']) }).openapi('DeviceRegistration');
export type DeviceRegistration = z.infer<typeof DeviceRegistration>;
