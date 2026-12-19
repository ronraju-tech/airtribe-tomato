import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { AdminStaffController } from './staff.controller.js';

@Module({ controllers: [AuthController, AdminStaffController] })
export class IdentityModule {}
