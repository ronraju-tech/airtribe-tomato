import { Phone, Uuid } from './common.js';
import { z } from './zod.js';

export const StaffRole = z.enum(['platform_admin', 'platform_support', 'brand_owner', 'brand_manager', 'outlet_manager', 'outlet_staff']);
export type StaffRole = z.infer<typeof StaffRole>;

export const OtpRequest = z.object({ phone: Phone }).openapi('OtpRequest');
export const OtpResponse = z.object({ requestId: Uuid, resendInS: z.number().int() }).openapi('OtpResponse');

export const Customer = z
  .object({ id: Uuid, phone: Phone, name: z.string().nullable(), email: z.string().nullable(), marketingConsent: z.boolean() })
  .openapi('Customer');
export type Customer = z.infer<typeof Customer>;

export const OtpVerifyRequest = z.object({ requestId: Uuid, otp: z.string().regex(/^\d{6}$/), deviceId: z.string().min(1).max(200) }).openapi('OtpVerifyRequest');
export const TokenPair = z.object({ accessToken: z.string(), refreshToken: z.string() }).openapi('TokenPair');
export const CustomerSession = TokenPair.extend({ customer: Customer }).openapi('CustomerSession');

export const StaffLoginRequest = z
  .object({ email: z.email().optional(), phone: Phone.optional(), password: z.string().min(1).max(200) })
  .refine((v) => !!v.email !== !!v.phone, 'Give exactly one of email or phone')
  .openapi('StaffLoginRequest');
export const StaffLoginResponse = z.object({ requestId: Uuid, otpRequired: z.literal(true) }).openapi('StaffLoginResponse');
export const StaffVerifyRequest = z
  .object({ requestId: Uuid, otp: z.string().regex(/^\d{6}$/), brandId: Uuid.optional(), deviceId: z.string().max(200).optional() })
  .openapi('StaffVerifyRequest');
export const StaffSession = TokenPair.extend({ roles: z.array(StaffRole), brandId: Uuid.nullable(), outletIds: z.array(Uuid) }).openapi('StaffSession');

export const RefreshRequest = z.object({ refreshToken: z.string().min(20) }).openapi('RefreshRequest');
export const LogoutRequest = RefreshRequest.openapi('LogoutRequest');

/** Access token claims (LLD 7.1). */
export type AccessClaims = {
  sub: string;
  typ: 'customer' | 'staff';
  bid: string | null;
  roles: StaffRole[];
  oids: string[];
  imp?: string;
};
