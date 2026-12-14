import { Logger } from '@nestjs/common';
import { Resend } from 'resend';
import { MailMessage, MailProvider, ProviderError } from './ports';

export class ResendMailProvider implements MailProvider {
  readonly name = 'resend';
  private readonly resendClient: Resend;

  constructor(
    apiKey: string,
    private readonly senderAddress: string,
  ) {
    this.resendClient = new Resend(apiKey);
  }

  async send(message: MailMessage): Promise<{ id: string | null }> {
    const { data, error } = await this.resendClient.emails.send({
      from: this.senderAddress,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });

    if (error) {
      throw new ProviderError(this.name, error.message, true);
    }
    return { id: data?.id ?? null };
  }
}

/** Development/test mail adapter that logs masked recipient + subject without exposing OTPs. */
export class LogMailProvider implements MailProvider {
  readonly name = 'log';
  private readonly logger = new Logger('Mail');
  readonly outbox: MailMessage[] = [];

  async send(message: MailMessage): Promise<{ id: string | null }> {
    this.outbox.push(message);
    const maskedRecipient = message.to.replace(/(^.).*(@.*$)/, '$1***$2');
    this.logger.log(`mail to=${maskedRecipient} subject="${message.subject}"`);
    return { id: null };
  }
}
