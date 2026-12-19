import { QuoteRequest, z } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { AccessRule, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { createQuote } from './quotes.js';

@Controller('v1/store')
@AccessRule({ brand: 'host', auth: 'optional', limit: 'store' })
export class StoreQuotesController {
  @Post('quotes')
  @HttpCode(200)
  quote(@Req() req: PipelineRequest, @Body(new Zod(QuoteRequest)) body: z.infer<typeof QuoteRequest>) {
    return createQuote(body, req.auth?.typ === 'customer' ? req.auth.sub : null);
  }
}
