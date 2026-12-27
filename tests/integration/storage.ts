import { execFileSync } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { AwsClient } from 'aws4fetch';
import { createStorage } from '@/lib/server/storage';

const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const keys = { accessKeyId: 'local', secretAccessKey: 'local-secret' };

/** A disposable S3 service, the same one that the lab uses. */
export async function startStorage() {
  const id = docker('run', '-d', '--rm', '-p', '127.0.0.1::7070', '--tmpfs', '/data', '--tmpfs', '/versions', '-e', `ROOT_ACCESS_KEY=${keys.accessKeyId}`, '-e', `ROOT_SECRET_KEY=${keys.secretAccessKey}`,
    'versity/versitygw:v1.12.0', '--port', ':7070', 'posix', '--versioning-dir', '/versions', '/data');
  const stop = () => void docker('stop', '-t', '1', id);
  const endpoint = `http://${docker('port', id, '7070/tcp')}`;
  const bucket = new AwsClient({ ...keys, service: 's3', region: 'us-east-1', retries: 0 });
  for (let attempt = 0; ; attempt += 1) {
    const create = (name: string) => bucket.fetch(`${endpoint}/${name}`, { method: 'PUT' }).catch(() => undefined);
    const files = await create('files');
    const created = files?.ok ? await create('files-uploads') : files;
    if (created?.ok) break;
    if (attempt === 50) {
      stop();
      throw new Error(`Storage did not start: ${created?.status}`);
    }
    await setTimeout(200);
  }
  const versions = await bucket.fetch(`${endpoint}/files?versioning=`, { method: 'PUT', body: '<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>' });
  if (!versions.ok) { stop(); throw new Error(`Versions were not enabled: ${versions.status}`); }
  /** How many versions there are of the files whose place contains this. */
  const countVersions = async (part: string) => ((await (await bucket.fetch(`${endpoint}/files?versions=`)).text()).match(/<Key>.*?<\/Key>/g) ?? []).filter((key) => key.includes(part)).length;
  const variables = { STORAGE_ENDPOINT: endpoint, STORAGE_BUCKET: 'files', STORAGE_ACCESS_KEY: keys.accessKeyId, STORAGE_SECRET_KEY: keys.secretAccessKey };
  return { storage: createStorage({ endpoint, bucket: 'files', ...keys }), withoutBucket: createStorage({ endpoint, bucket: 'other', ...keys }), variables, countVersions, stop };
}
