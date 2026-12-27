import { execFileSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import pg from 'pg';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();

// Uses the given database, or starts a disposable PostgreSQL 16 with the same
// roles as infra/lab/provision.sh.
export default async function setup() {
  const { INTEGRATION_DATABASE_ADMIN_URL, INTEGRATION_DATABASE_URL, INTEGRATION_DATABASE_PREVIOUS_URL } = process.env;
  const given = [INTEGRATION_DATABASE_ADMIN_URL, INTEGRATION_DATABASE_URL, INTEGRATION_DATABASE_PREVIOUS_URL].filter(Boolean).length;
  if (given === 3) return;
  if (given > 0) throw new Error('Set the three INTEGRATION_DATABASE_* URLs, or none.');
  const id = docker('run', '-d', '--rm', '-e', 'POSTGRES_PASSWORD=local', '-p', '127.0.0.1::5432', 'postgres:16-alpine');
  const stop = () => void docker('stop', '-t', '1', id);
  try {
    const host = docker('port', id, '5432/tcp');
    const url = (role: string, db: string) => `postgresql://${role}:local@${host}/${db}`;
    const admin = await connect(url('postgres', 'postgres'));
    await admin.query("create role cc_admin login password 'local' nosuperuser nobypassrls");
    await admin.query("create role cc_app login password 'local' nosuperuser nobypassrls");
    await admin.query('create database integration owner cc_admin');
    await admin.query('create database previous owner cc_admin');
    await admin.end();
    for (const db of ['integration', 'previous']) {
      const owner = await connect(url('cc_admin', db));
      await owner.query('alter default privileges in schema public grant select, insert, update, delete on tables to cc_app');
      await owner.query('alter default privileges in schema public grant usage, select on sequences to cc_app');
      await owner.end();
    }
    process.env.INTEGRATION_DATABASE_ADMIN_URL = url('cc_admin', 'integration');
    process.env.INTEGRATION_DATABASE_URL = url('cc_app', 'integration');
    process.env.INTEGRATION_DATABASE_PREVIOUS_URL = url('cc_admin', 'previous');
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}

async function connect(url: string, attempts = 60): Promise<pg.Client> {
  const client = new pg.Client(url);
  client.on('error', () => {});
  try {
    await client.connect();
    return client;
  } catch (error) {
    if (attempts === 0) throw error;
    await setTimeout(500);
    return connect(url, attempts - 1);
  }
}
