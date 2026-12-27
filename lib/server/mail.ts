import nodemailer, { type Transporter } from 'nodemailer';

/** A server that does not answer is reported while the code is still useful. */
const patience = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };
let transport: Transporter | undefined;

/** Sends one email through the server of SMTP_URL: a local mailbox in the laboratory, a delivery service in production. */
export async function sendMail(mail: { to: string; subject: string; text: string }): Promise<void> {
  const { SMTP_URL, MAIL_FROM } = process.env;
  if (!SMTP_URL) throw new Error('SMTP_URL is missing: the email was not sent');
  transport ??= nodemailer.createTransport({ url: SMTP_URL, ...patience }, { from: MAIL_FROM });
  await transport.sendMail(mail);
}
