import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

// Only services may touch Prisma (invariant #3) - controllers never import this.
@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
