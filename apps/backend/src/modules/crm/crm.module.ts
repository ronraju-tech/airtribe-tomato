import { Module } from '@nestjs/common';
import { StoreMeController } from './me.controller.js';

@Module({ controllers: [StoreMeController] })
export class CrmModule {}
