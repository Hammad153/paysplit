import { Injectable } from '@nestjs/common';
import type { SupportRequestInput } from '@paysplit/contracts';
import { MoreThan } from 'typeorm';
import { AppError } from '../../common/errors';
import { likeEscape, paginate } from '../../common/pagination';
import { AuditService } from '../../core/audit.service';
import { TxService } from '../../core/tx.service';
import { SupportRequest, User } from '../../entities';

export const SUPPORT_REQUESTS_PER_DAY = 5;
const ONE_DAY_MS = 86_400_000;

@Injectable()
export class SupportService {
  constructor(
    private readonly txService: TxService,
    private readonly auditService: AuditService,
  ) {}

  async create(user: User, input: SupportRequestInput) {
    return this.txService.run(async (manager) => {
      await manager.getRepository(User).findOne({
        where: { id: user.id },
        lock: { mode: 'pessimistic_write' },
      });

      const windowStart = new Date(Date.now() - ONE_DAY_MS);
      const recentCount = await manager.getRepository(SupportRequest).count({
        where: { userId: user.id, createdAt: MoreThan(windowStart) },
      });

      if (recentCount >= SUPPORT_REQUESTS_PER_DAY) {
        throw new AppError('SUPPORT_LIMIT', 'You have sent several messages today. We will reply to those first.', 429);
      }

      const requestRepo = manager.getRepository(SupportRequest);
      const created = await requestRepo.save(
        requestRepo.create({
          userId: user.id,
          category: input.category,
          message: input.message,
        }),
      );

      await this.auditService.log(
        {
          actorId: user.id,
          userId: user.id,
          action: 'support.requested',
          entity: 'support_request',
          entityId: created.id,
          meta: { category: input.category },
        },
        manager,
      );

      return { id: created.id, category: created.category, createdAt: created.createdAt };
    });
  }

  async list(query: { page: number; pageSize: number; search?: string; category?: string }) {
    const builder = this.txService.manager
      .getRepository(SupportRequest)
      .createQueryBuilder('req')
      .innerJoin(User, 'usr', 'usr.id = req.user_id')
      .select([
        'req.id AS id',
        'req.category AS category',
        'req.message AS message',
        'req.created_at AS "createdAt"',
        'req.user_id AS "userId"',
        'usr.email AS "userEmail"',
      ])
      .addSelect("usr.first_name || ' ' || usr.last_name", 'userName');

    if (query.category) {
      builder.andWhere('req.category = :category', { category: query.category });
    }
    if (query.search) {
      builder.andWhere(
        "(usr.email ILIKE :search OR req.message ILIKE :search OR (usr.first_name || ' ' || usr.last_name) ILIKE :search)",
        { search: likeEscape(query.search) },
      );
    }

    const total = await builder.getCount();
    const items = await builder
      .orderBy('req.created_at', 'DESC')
      .offset((query.page - 1) * query.pageSize)
      .limit(query.pageSize)
      .getRawMany();

    return paginate(items, total, query.page, query.pageSize);
  }
}
