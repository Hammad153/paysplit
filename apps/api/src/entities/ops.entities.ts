import type { NotificationKind, SupportCategory } from '@paysplit/contracts';
import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from './base';

@Entity('notifications')
export class Notification extends BaseEntity {
  @Index() @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 30 }) kind: NotificationKind;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'varchar', length: 1000 }) body: string;
  @Column({ type: 'varchar', length: 300, nullable: true }) link: string | null;
  @Column({ name: 'read_at', type: 'timestamptz', nullable: true }) readAt: Date | null;
  /** NONE | QUEUED | SENDING | SENT | FAILED | SKIPPED — claimed before the provider is called. */
  @Column({ name: 'email_status', type: 'varchar', length: 10, default: 'NONE' }) emailStatus: string;
  @Index({ unique: true, where: 'dedupe_key IS NOT NULL' })
  @Column({ name: 'dedupe_key', type: 'varchar', length: 160, nullable: true })
  dedupeKey: string | null;
}

@Entity('audit_log')
export class AuditLog {
  @Column({ primary: true, type: 'uuid', generated: 'uuid' }) id: string;
  @Column({ name: 'actor_id', type: 'uuid', nullable: true }) actorId: string | null;
  @Index() @Column({ name: 'user_id', type: 'uuid', nullable: true }) userId: string | null;
  @Column({ type: 'varchar', length: 60 }) action: string;
  @Column({ type: 'varchar', length: 40, nullable: true }) entity: string | null;
  @Column({ name: 'entity_id', type: 'uuid', nullable: true }) entityId: string | null;
  @Column({ type: 'jsonb', nullable: true }) meta: Record<string, unknown> | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) ip: string | null;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}

@Entity('idempotency_keys')
@Index(['userId', 'key'], { unique: true })
export class IdempotencyKey {
  @Column({ primary: true, type: 'uuid', generated: 'uuid' }) id: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 100 }) key: string;
  @Column({ type: 'varchar', length: 100 }) route: string;
  @Column({ type: 'jsonb', nullable: true }) response: Record<string, unknown> | null;
  @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}

/** A message from a signed-in user to support. Kept as a record; the metric counts these per topic. */
@Entity('support_requests')
export class SupportRequest {
  @Column({ primary: true, type: 'uuid', generated: 'uuid' }) id: string;
  @Index('IDX_support_requests_user') @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ type: 'varchar', length: 20 }) category: SupportCategory;
  @Column({ type: 'varchar', length: 2000 }) message: string;
  @Index('IDX_support_requests_created') @Column({ name: 'created_at', type: 'timestamptz', default: () => 'now()' }) createdAt: Date;
}
