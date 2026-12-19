import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { AccessRule, audit, DomainError, listDeadJobs, replayDeadJob, type PipelineRequest } from '../modules/platform/platform.public.js';

/** Dead-letter list and replay for platform admins (LLD 8.3). */
@Controller('v1/platform/dead-jobs')
@AccessRule({ brand: 'none', auth: 'staff', roles: ['platform_admin'] })
export class DeadJobsController {
  @Get()
  async list() {
    const rows = (await listDeadJobs()) as Array<{ id: string; handler: string; attempts: number; last_error: string | null; dead_at: Date }>;
    return { items: rows.map((r) => ({ id: r.id, handler: r.handler, attempts: r.attempts, lastError: r.last_error, deadAt: new Date(r.dead_at).toISOString() })) };
  }

  @Post(':jobId/replay')
  @HttpCode(204)
  async replay(@Req() req: PipelineRequest, @Param('jobId') id: string) {
    if (!(await replayDeadJob(id))) throw new DomainError('NOT_FOUND', 'No dead job with this id');
    await audit({ brandId: null, actorId: req.auth!.sub, actorRole: 'platform_admin', action: 'job.replay', targetType: 'job', targetId: id });
  }
}
