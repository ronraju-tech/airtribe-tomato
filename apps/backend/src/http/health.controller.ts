import { Controller, Get } from '@nestjs/common';
import { AccessRule } from '../modules/platform/platform.public.js';

@Controller('v1/health')
@AccessRule({ brand: 'none', auth: 'none' })
export class HealthController {
  @Get()
  health() {
    return { ok: true };
  }
}
