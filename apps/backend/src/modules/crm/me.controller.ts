import { AddressInput, AddressPatch, DeviceRegistration, MePatch, Uuid, z } from '@airtribe/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { AccessRule, db, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { getAddress, getCustomer, toAddress } from './crm.public.js';
import { addressCols, addresses, customers, deviceTokens } from './schema.js';

const AddressId = new Zod(Uuid);
/** Profile and saved addresses for the signed-in customer (LLD 4.3, T23). */
@Controller('v1/store/me')
@AccessRule({ brand: 'host', auth: 'customer', limit: 'store' })
export class StoreMeController {
  @Get()
  async me(@Req() req: PipelineRequest) {
    const c = await getCustomer(req.auth!.sub);
    if (!c) throw new DomainError('NOT_FOUND', 'Customer not found');
    return c;
  }

  @Patch()
  async patch(@Req() req: PipelineRequest, @Body(new Zod(MePatch)) body: z.infer<typeof MePatch>) {
    // consent_at records when consent was last given or withdrawn (DPDP).
    const consent = body.marketingConsent === undefined ? {} : { consentAt: new Date() };
    if (Object.keys(body).length) await db().update(customers).set({ ...body, ...consent, updatedAt: new Date() }).where(eq(customers.id, req.auth!.sub));
    return this.me(req);
  }

  /** Registers a push token; a token moves to whoever signed in on that device last. */
  @Post('devices')
  @HttpCode(204)
  async device(@Req() req: PipelineRequest, @Body(new Zod(DeviceRegistration)) b: DeviceRegistration) {
    const row = { brandId: req.brandId!, customerId: req.auth!.sub, platform: b.platform, lastSeenAt: new Date() };
    await db().insert(deviceTokens).values({ token: b.token, ...row }).onConflictDoUpdate({ target: deviceTokens.token, set: row });
  }

  @Get('addresses')
  async list(@Req() req: PipelineRequest) {
    const rows = await db().select(addressCols).from(addresses).where(eq(addresses.customerId, req.auth!.sub)).orderBy(asc(addresses.createdAt));
    return { items: rows.map(toAddress), nextCursor: null };
  }

  @Post('addresses')
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(AddressInput)) body: z.infer<typeof AddressInput>) {
    const id = uuidv7();
    await db().insert(addresses).values({ id, brandId: req.brandId!, customerId: req.auth!.sub, ...body });
    return getAddress(req.auth!.sub, id);
  }

  @Patch('addresses/:addressId')
  async update(@Req() req: PipelineRequest, @Param('addressId', AddressId) id: string, @Body(new Zod(AddressPatch)) body: z.infer<typeof AddressPatch>) {
    await getAddress(req.auth!.sub, id);
    if (Object.keys(body).length) await db().update(addresses).set(body).where(eq(addresses.id, id));
    return getAddress(req.auth!.sub, id);
  }

  @Delete('addresses/:addressId')
  @HttpCode(204)
  async remove(@Req() req: PipelineRequest, @Param('addressId', AddressId) id: string) {
    const [a] = await db().delete(addresses).where(and(eq(addresses.id, id), eq(addresses.customerId, req.auth!.sub))).returning({ id: addresses.id });
    if (!a) throw new DomainError('NOT_FOUND', 'Address not found');
  }
}
