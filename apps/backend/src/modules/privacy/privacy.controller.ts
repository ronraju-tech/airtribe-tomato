import { DataRequest } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { anonymiseCustomer, customerData } from '../crm/crm.public.js';
import { revokeSubject } from '../identity/identity.public.js';
import { ordersForExport } from '../orders/orders.public.js';
import { AccessRule, audit, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';

/** DPDP export and delete for the signed-in customer (LLD 7.4). Both are audited. */
@Controller('v1/store/me/data-requests')
@AccessRule({ brand: 'host', auth: 'customer', limit: 'store' })
export class DataRequestsController {
  @Post()
  @HttpCode(200)
  async create(@Req() req: PipelineRequest, @Body(new Zod(DataRequest)) b: { kind: 'export' | 'delete' }) {
    const id = req.auth!.sub;
    const data = await customerData(id);
    if (!data) throw new DomainError('NOT_FOUND', 'Customer not found');
    await audit({ brandId: req.brandId!, actorId: id, actorRole: 'customer', action: `customer.data_${b.kind}`, targetType: 'customer', targetId: id });
    if (b.kind === 'export') return { kind: b.kind, export: { exportedAt: new Date().toISOString(), ...data, orders: await ordersForExport(id) } };
    await anonymiseCustomer(id);
    await revokeSubject('customer', id);
    return { kind: b.kind, export: null };
  }
}
