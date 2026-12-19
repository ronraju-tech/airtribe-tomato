import { DriveFakeJob, FAKE_ACTIONS, z } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { AccessRule, DomainError, Zod } from '../platform/platform.public.js';
import { deliveryProvider } from './delivery.js';
import { FakeDelivery } from './fake.js';

function fake() {
  const p = deliveryProvider('fake');
  if (!(p instanceof FakeDelivery)) throw new DomainError('NOT_FOUND', 'The fake 3PL is not enabled');
  return p;
}

/** Platform admin drives the fake partner's jobs for demos and tests (LLD 8). Partner jobs carry no brand data beyond pickup and drop. */
@Controller('v1/platform/fake-3pl')
@AccessRule({ brand: 'none', auth: 'staff', roles: ['platform_admin'] })
export class FakeDeliveryController {
  @Get('jobs')
  async list() {
    return { items: await fake().list() };
  }

  @Post('jobs/:partnerJobId/:action')
  @HttpCode(200)
  drive(@Param('partnerJobId') id: string, @Param('action', new Zod(z.enum(FAKE_ACTIONS))) action: (typeof FAKE_ACTIONS)[number], @Body(new Zod(DriveFakeJob)) b: DriveFakeJob) {
    return fake().drive(id, action, b.reason);
  }
}
