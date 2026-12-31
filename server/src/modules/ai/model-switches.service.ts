import { Injectable } from '@nestjs/common';
import type { ModelInfo, ModelList, ModelSwitch } from '@ai-chatbot/shared';
import { ApiException } from '../../common/exceptions/api-exception.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { ModelCatalog } from './model-catalog.service.js';
import type { ResolvedModel } from './model-catalog.service.js';
import { MODELS, toInfo } from './models.config.js';

/**
 * The models people may use: those of the catalog that no admin switched off (ADR-0033).
 * Whatever picks a model for a turn asks here; the catalog only knows about keys.
 */
@Injectable()
export class ModelSwitchesService {
  constructor(
    private readonly catalog: ModelCatalog,
    private readonly prisma: PrismaService,
  ) {}

  /** In config order. */
  async available(): Promise<ModelInfo[]> {
    const off = await this.offIds();
    return this.catalog.available().filter((m) => !off.has(m.id));
  }

  /** Every available model, ready to be asked. */
  async resolveAll(): Promise<ResolvedModel[]> {
    return (await this.available()).flatMap(
      ({ id }) => this.catalog.resolve(id) ?? [],
    );
  }

  /** null when the model is unknown, has no key or is off. */
  async resolve(modelId: string): Promise<ResolvedModel | null> {
    const found = this.catalog.resolve(modelId);
    if (!found) return null;
    const off = await this.prisma.disabledModel.findUnique({
      where: { modelId },
    });
    return off ? null : found;
  }

  async list(): Promise<ModelList> {
    const models = await this.available();
    const ids = new Set(models.map((m) => m.id));
    return {
      models,
      off: MODELS.filter((m) => !ids.has(m.id)).map(toInfo),
    };
  }

  /** Every model of the config, for admins. */
  async switches(): Promise<ModelSwitch[]> {
    const off = await this.offIds();
    const withKey = this.idsWithKey();
    return MODELS.map(({ id, label, provider }) => ({
      modelId: id,
      label,
      provider,
      enabled: !off.has(id),
      hasKey: withKey.has(id),
    }));
  }

  /** For everybody, from the next turn on. Refuses to leave no model to use. */
  async set(modelId: string, enabled: boolean): Promise<void> {
    const withKey = this.idsWithKey();
    if (!withKey.has(modelId)) {
      throw new ApiException(400, {
        code: 'VALIDATION_FAILED',
        fields: { modelId: 'MODEL_UNAVAILABLE' },
      });
    }
    if (enabled) {
      await this.prisma.disabledModel.deleteMany({ where: { modelId } });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      // One at a time, or two at once could each take the other for the one that is left.
      await tx.$executeRaw`LOCK TABLE "DisabledModel" IN SHARE ROW EXCLUSIVE MODE`;
      const rows = await tx.disabledModel.findMany();
      const off = new Set([...rows.map((r) => r.modelId), modelId]);
      if ([...withKey].every((id) => off.has(id))) {
        throw new ApiException(409, { code: 'LAST_MODEL' });
      }
      await tx.disabledModel.upsert({
        where: { modelId },
        create: { modelId },
        update: {},
      });
    });
  }

  private idsWithKey(): Set<string> {
    return new Set(this.catalog.available().map((m) => m.id));
  }

  private async offIds(): Promise<Set<string>> {
    const rows = await this.prisma.disabledModel.findMany();
    return new Set(rows.map((r) => r.modelId));
  }
}
