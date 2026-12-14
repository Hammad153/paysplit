import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MANDATORY_NOTIFICATION_KINDS, type NotificationKind } from '@paysplit/contracts';
import { EntityManager } from 'typeorm';
import { returnedRows } from '../common/pagination';
import { ENV, Env } from '../config/env';
import { Notification, User } from '../entities';
import { MAIL_PROVIDER, MailProvider } from '../providers/ports';
import { JOB, JobsService } from './jobs.service';
import { EmailTemplateInput, renderEmail } from './mail-templates';
import { AfterCommit, TxService } from './tx.service';

const MANDATORY_EMAIL_KINDS: ReadonlySet<NotificationKind> = new Set(MANDATORY_NOTIFICATION_KINDS);

export interface NotifyInput {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link?: string;
  email?: boolean;
  dedupeKey?: string;
}

interface ClaimedNotificationRow {
  user_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string | null;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger('Notifications');

  constructor(
    private readonly txService: TxService,
    private readonly jobsService: JobsService,
    @Inject(MAIL_PROVIDER) private readonly mailProvider: MailProvider,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onModuleInit(): void {
    this.jobsService.register(JOB.sendEmail, (payload: { notificationId: string }) =>
      this.deliverEmail(payload.notificationId),
    );
  }

  /** Persists an in-app notification inside the caller's transaction and schedules email delivery after commit. */
  async notify(manager: EntityManager, registerAfterCommit: AfterCommit, input: NotifyInput): Promise<void> {
    const shouldEmail = input.email !== false;
    const insertResult = await manager
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values({
        userId: input.userId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        link: input.link ?? null,
        emailStatus: shouldEmail ? 'QUEUED' : 'NONE',
        dedupeKey: input.dedupeKey ?? null,
      })
      .orIgnore()
      .returning(['id'])
      .execute();

    const notificationId: string | undefined = insertResult.raw?.[0]?.id;
    if (notificationId && shouldEmail) {
      registerAfterCommit(() =>
        this.jobsService.enqueue(JOB.sendEmail, { notificationId }, { jobId: `email:${notificationId}` }),
      );
    }
  }

  /** Sends an immediate transactional email (OTP codes, password resets) without creating an in-app item. */
  async sendDirect(recipient: string, subject: string, content: EmailTemplateInput): Promise<void> {
    const { html, text } = renderEmail(content);
    await this.mailProvider.send({ to: recipient, subject, html, text });
  }

  private async deliverEmail(notificationId: string): Promise<void> {
    const claimResult = await this.txService.manager.query(
      `UPDATE notifications
       SET email_status = 'SENDING', updated_at = now()
       WHERE id = $1 AND email_status IN ('QUEUED', 'FAILED')
       RETURNING user_id, kind, title, body, link`,
      [notificationId],
    );

    const row = returnedRows<ClaimedNotificationRow>(claimResult)[0];
    if (!row) {
      return;
    }

    const recipientUser = await this.txService.manager.getRepository(User).findOne({ where: { id: row.user_id } });
    const allowEmail = Boolean(recipientUser && (MANDATORY_EMAIL_KINDS.has(row.kind) || (recipientUser.emailNotifications && recipientUser.notificationPrefs?.[row.kind as NotificationKind] !== false)));

    if (!allowEmail || !recipientUser) {
      await this.txService.manager.update(Notification, { id: notificationId }, { emailStatus: 'SKIPPED' });
      return;
    }

    try {
      await this.sendDirect(recipientUser.email, row.title, {
        title: row.title,
        paragraphs: [`Hi ${recipientUser.firstName},`, row.body],
        cta: row.link ? { label: 'Open PaySplit', url: `${this.env.WEB_ORIGIN}${row.link}` } : undefined,
      });
      await this.txService.manager.update(Notification, { id: notificationId }, { emailStatus: 'SENT' });
    } catch (error) {
      await this.txService.manager.update(Notification, { id: notificationId }, { emailStatus: 'FAILED' });
      const detail = error instanceof Error ? error.message : String(error);
      this.logger.warn(`email ${notificationId} failed: ${detail}`);
      throw error;
    }
  }
}
