import { createServer, type Socket } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

/** A mail server that accepts everything and keeps what it receives. */
async function mailbox() {
  const received: string[] = [];
  const server = createServer((socket: Socket) => {
    let body = false;
    socket.write('220 ready\r\n');
    socket.on('data', (data) => {
      received.push(data.toString());
      const all = received.join('');
      if (body) {
        if (!all.endsWith('\r\n.\r\n')) return; // it may arrive in several parts
        body = false;
      } else if (/^DATA/.test(data.toString())) {
        body = true;
        return void socket.write('354 go on\r\n');
      }
      socket.write('250 ok\r\n');
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as { port: number }).port, received, close: () => server.close() };
}

test('an email leaves through the configured server, from our address', async () => {
  const box = await mailbox();
  vi.stubEnv('SMTP_URL', `smtp://127.0.0.1:${box.port}`);
  vi.stubEnv('MAIL_FROM', 'ContruControl <avisos@ejemplo.test>');
  const { sendMail } = await import('./mail.ts');
  await sendMail({ to: 'persona@ejemplo.test', subject: 'Prueba', text: 'Tu codigo es 123456.' });
  box.close();
  const all = box.received.join('');
  expect(all).toContain('RCPT TO:<persona@ejemplo.test>');
  expect(all).toMatch(/From: ContruControl <avisos@ejemplo.test>/);
  expect(all).toContain('Tu codigo es 123456.');
});

test('without a server it says so instead of losing the email', async () => {
  vi.stubEnv('SMTP_URL', '');
  const { sendMail } = await import('./mail.ts');
  await expect(sendMail({ to: 'persona@ejemplo.test', subject: 'Prueba', text: '' })).rejects.toThrow('SMTP_URL is missing');
});
