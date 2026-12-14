import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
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

/**
 * SMTP adapter (for example an assessor-provided relay). Unlike Resend's shared test sender, an SMTP relay
 * on a verified domain can deliver verification codes to arbitrary recipient addresses.
 */
export class SmtpMailProvider implements MailProvider {
  readonly name = 'smtp';
  private readonly transport: Transporter;

  constructor(
    options: { host: string; port: number; user: string; pass: string },
    private readonly senderAddress: string,
  ) {
    this.transport = createTransport({
      host: options.host,
      port: options.port,
      secure: options.port === 465,
      auth: { user: options.user, pass: options.pass },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
  }

  async send(message: MailMessage): Promise<{ id: string | null }> {
    try {
      const info = await this.transport.sendMail({ from: this.senderAddress, to: message.to, subject: message.subject, html: message.html, text: message.text });
      return { id: info.messageId ?? null };
    } catch (error) {
      throw new ProviderError(this.name, error instanceof Error ? error.message : 'SMTP send failed', true);
    }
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
