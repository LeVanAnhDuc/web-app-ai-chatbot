import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AttachmentsController } from './attachments.controller.js';
import { FilesController } from './files.controller.js';
import { AttachmentsService } from './attachments.service.js';
import { OfficeToolsService } from './office-tools.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AttachmentsController, FilesController],
  providers: [AttachmentsService, OfficeToolsService],
  exports: [AttachmentsService, OfficeToolsService],
})
export class AttachmentsModule {}
