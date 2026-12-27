import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AttachmentsController } from './attachments.controller.js';
import { FilesController } from './files.controller.js';
import { AttachmentsService } from './attachments.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AttachmentsController, FilesController],
  providers: [AttachmentsService],
  exports: [AttachmentsService],
})
export class AttachmentsModule {}
