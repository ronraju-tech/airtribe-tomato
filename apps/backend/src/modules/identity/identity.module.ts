import { Module } from '@nestjs/common';
import { ImpersonateController } from './impersonate.controller.js';
import { AuthController } from './auth.controller.js';
import { AdminStaffController } from './staff.controller.js';

@Module({ controllers: [AuthController, AdminStaffController, ImpersonateController] })
export class IdentityModule {}
