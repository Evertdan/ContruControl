import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { AwsClient } from 'aws4fetch';
import startPostgres from '../integration/postgres';
import { startStorage } from '../integration/storage';

const { JOURNEYS_PORT: port, JOURNEYS_DIR: dir } = process.env as Record<string, string>;

/** Starts the app as in production: its own PostgreSQL with the role that owns nothing, private files and email. */
export default async function setup() {
  const origin = `http://127.0.0.1:${port}`;
  // Never a base that somebody prepared for other tests.
  for (const name of ['INTEGRATION_DATABASE_ADMIN_URL', 'INTEGRATION_DATABASE_URL', 'INTEGRATION_DATABASE_PREVIOUS_URL']) delete process.env[name];
  const stops: (() => unknown)[] = [];
  const stopAll = async () => { for (const stop of stops.reverse()) await stop(); };
  try {
    stops.push((await startPostgres())!);
    execFileSync('node', ['db/migrate.ts'], { env: { ...process.env, DATABASE_ADMIN_URL: process.env.INTEGRATION_DATABASE_ADMIN_URL } });
    const files = await startStorage();
    stops.push(files.stop);
    await allowUploads(files.variables, origin);
    const mail = await startMailbox();
    stops.push(mail.stop);

    const log = openSync(join(dir!, 'app.log'), 'a');
    const app = spawn('node', ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port!], {
      stdio: ['ignore', log, log],
      env: { ...process.env, ...files.variables, NODE_ENV: 'production', DEMO_DATA: 'yes', DATABASE_URL: process.env.INTEGRATION_DATABASE_URL, APP_URL: origin, BETTER_AUTH_SECRET: 'only-for-the-journeys-0123456789abcdef', SMTP_URL: mail.url, MAIL_FROM: 'ContruControl <avisos@ejemplo.test>' },
    });
    const ended = new Promise<void>((resolve) => { app.once('exit', () => resolve()); });
    stops.push(() => { app.kill(); return ended; });
    for (let attempt = 0; !(await fetch(`${origin}/api/health`).then(({ ok }) => ok, () => false)); attempt += 1) {
      if (attempt === 240 || app.exitCode !== null) throw new Error(`The app did not start:\n${readFileSync(join(dir!, 'app.log'), 'utf8')}`);
      await setTimeout(500);
    }
    return stopAll;
  } catch (error) {
    await stopAll();
    throw error;
  }
}

/** In production the files share the address of the app. Here they have another port, and the browser asks for permission. */
async function allowUploads({ STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY, STORAGE_SECRET_KEY }: Awaited<ReturnType<typeof startStorage>>['variables'], origin: string) {
  const client = new AwsClient({ accessKeyId: STORAGE_ACCESS_KEY, secretAccessKey: STORAGE_SECRET_KEY, service: 's3', region: 'us-east-1' });
  const body = `<CORSConfiguration><CORSRule><AllowedOrigin>${origin}</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedMethod>GET</AllowedMethod><AllowedHeader>*</AllowedHeader></CORSRule></CORSConfiguration>`;
  const answer = await client.fetch(`${STORAGE_ENDPOINT}/${STORAGE_BUCKET}-uploads?cors=`, { method: 'PUT', body, headers: { 'content-md5': createHash('md5').update(body).digest('base64') } });
  if (!answer.ok) throw new Error(`The uploads were not allowed: ${answer.status} ${await answer.text()}`);
}

/** Receives every email and adds it to a file with the address of who receives it. */
async function startMailbox() {
  const server = createServer((socket) => {
    let received = '';
    let isBody = false;
    socket.on('error', () => {});
    socket.on('data', (data) => {
      received += data;
      if (isBody && !received.endsWith('\r\n.\r\n')) return; // it may arrive in several parts
      if (isBody) appendFileSync(join(dir!, `${/RCPT TO:<([\w.@-]+)>/.exec(received)![1]}.eml`), received);
      isBody = !isBody && String(data).startsWith('DATA');
      socket.write(isBody ? '354 go on\r\n' : '250 ok\r\n');
    });
    socket.write('220 ready\r\n');
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { url: `smtp://127.0.0.1:${(server.address() as { port: number }).port}`, stop: () => { server.close(); } };
}
