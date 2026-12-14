import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditLog } from '../entities';
import { TxService } from './tx.service';

export interface AuditEntry {
  actorId: string | null;
  userId: string | null;
  action: string;
  entity?: string;
  entityId?: string;
  meta?: Record<string, unknown>;
  ip?: string | null;
}

/** Append-only audit log writer; callers may pass an active transaction manager. */
@Injectable()
export class AuditService {
  constructor(private readonly txService: TxService) {}

  async log(entry: AuditEntry, entityManager?: EntityManager): Promise<void> {
    const manager = entityManager ?? this.txService.manager;
    const repository = manager.getRepository(AuditLog);
    const record = repository.create({
      actorId: entry.actorId,
      userId: entry.userId,
      action: entry.action,
      entity: entry.entity ?? null,
      entityId: entry.entityId ?? null,
      meta: entry.meta ?? null,
      ip: entry.ip ?? null,
    });
    await repository.save(record);
  }
}
