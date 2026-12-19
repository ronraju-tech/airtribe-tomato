import { type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** @Body(new Zod(Schema)): parses with the contracts schema; ZodError becomes VALIDATION_FAILED. */
export class Zod<S extends z.ZodTypeAny> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly schema: S) {}
  transform(value: unknown) {
    return this.schema.parse(value ?? {});
  }
}
