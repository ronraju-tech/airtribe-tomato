import { CustomerSession, LogoutRequest, OtpRequest, OtpVerifyRequest, RefreshRequest, StaffLoginRequest, StaffVerifyRequest, z } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { findOrCreateCustomer } from '../crm/crm.public.js';
import { AccessRule, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { requestOtp, RESEND_IN_S, verifyOtp } from './otp.js';
import { issueRefresh, revokeRefresh, rotateRefresh } from './refresh.js';
import { config } from '../../config.js';
import { checkStaffPassword, DEMO_CUSTOMER_PHONE, DEMO_STAFF_DOMAIN, staffGrant } from './staff.js';
import { signAccess } from './tokens.js';

type CustomerOtp = { kind: 'customer'; phone: string; brandId: string };
type StaffOtp = { kind: 'staff'; staffId: string };

@Controller('v1/auth')
export class AuthController {
  @Post('otp')
  @HttpCode(200)
  @AccessRule({ brand: 'host', auth: 'none', limit: 'store' })
  async otp(@Req() req: PipelineRequest, @Body(new Zod(OtpRequest)) body: z.infer<typeof OtpRequest>) {
    const demoOtp = body.phone === DEMO_CUSTOMER_PHONE ? config().DEMO_STAFF_OTP : undefined;
    const requestId = await requestOtp<CustomerOtp>(body.phone, req.ip ?? 'unknown', { kind: 'customer', phone: body.phone, brandId: req.brandId! }, demoOtp);
    return { requestId, resendInS: RESEND_IN_S };
  }

  @Post('verify')
  @HttpCode(200)
  @AccessRule({ brand: 'host', auth: 'none', limit: 'store' })
  async verify(@Req() req: PipelineRequest, @Body(new Zod(OtpVerifyRequest)) body: z.infer<typeof OtpVerifyRequest>): Promise<z.infer<typeof CustomerSession>> {
    const p = await verifyOtp<CustomerOtp | StaffOtp>(body.requestId, body.otp);
    // An OTP sent for brand A cannot log in on brand B.
    if (p.kind !== 'customer' || p.brandId !== req.brandId) throw new DomainError('OTP_INVALID');
    const customer = await findOrCreateCustomer(p.phone);
    const accessToken = await signAccess({ sub: customer.id, typ: 'customer', bid: p.brandId, roles: [], oids: [] });
    const refreshToken = await issueRefresh({ subjectType: 'customer', subjectId: customer.id, brandId: p.brandId, deviceId: body.deviceId });
    return { accessToken, refreshToken, customer };
  }

  @Post('staff/login')
  @HttpCode(200)
  @AccessRule({ brand: 'none', auth: 'none', limit: 'store' })
  async staffLogin(@Req() req: PipelineRequest, @Body(new Zod(StaffLoginRequest)) body: z.infer<typeof StaffLoginRequest>) {
    const { staffId, phone, email } = await checkStaffPassword(body, body.password);
    const demoOtp = email?.endsWith(DEMO_STAFF_DOMAIN) ? config().DEMO_STAFF_OTP : undefined;
    const requestId = await requestOtp<StaffOtp>(phone, req.ip ?? 'unknown', { kind: 'staff', staffId }, demoOtp);
    return { requestId, otpRequired: true as const };
  }

  @Post('staff/verify')
  @HttpCode(200)
  @AccessRule({ brand: 'none', auth: 'none', limit: 'store' })
  async staffVerify(@Body(new Zod(StaffVerifyRequest)) body: z.infer<typeof StaffVerifyRequest>) {
    const p = await verifyOtp<CustomerOtp | StaffOtp>(body.requestId, body.otp);
    if (p.kind !== 'staff') throw new DomainError('OTP_INVALID');
    const g = await staffGrant(p.staffId, body.brandId);
    const accessToken = await signAccess({ sub: p.staffId, typ: 'staff', bid: g.brandId, roles: g.roles, oids: g.outletIds });
    const refreshToken = await issueRefresh({ subjectType: 'staff', subjectId: p.staffId, brandId: g.brandId, deviceId: body.deviceId });
    return { accessToken, refreshToken, roles: g.roles, brandId: g.brandId, outletIds: g.outletIds };
  }

  @Post('refresh')
  @HttpCode(200)
  @AccessRule({ brand: 'none', auth: 'none', limit: 'store' })
  async refresh(@Body(new Zod(RefreshRequest)) body: z.infer<typeof RefreshRequest>) {
    const { subject, token } = await rotateRefresh(body.refreshToken);
    const claims = subject.subjectType === 'customer'
      ? { sub: subject.subjectId, typ: 'customer' as const, bid: subject.brandId, roles: [], oids: [] }
      : await staffGrant(subject.subjectId, subject.brandId).then((g) => ({ sub: subject.subjectId, typ: 'staff' as const, bid: g.brandId, roles: g.roles, oids: g.outletIds }));
    return { accessToken: await signAccess(claims), refreshToken: token };
  }

  @Post('logout')
  @HttpCode(204)
  @AccessRule({ brand: 'none', auth: 'none', limit: 'store' })
  async logout(@Body(new Zod(LogoutRequest)) body: z.infer<typeof LogoutRequest>) {
    await revokeRefresh(body.refreshToken);
  }
}
