import { setTimeout } from 'node:timers/promises';
import { AwsClient } from 'aws4fetch';

/** Addresses last 5 minutes: guide 07. */
export const linkSeconds = 300;
export type Storage = ReturnType<typeof createStorage>;
type Options = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

/**
 * Private files in any service compatible with S3. The bucket keeps the replaced and deleted
 * versions; what is not checked yet goes to another one without versions, named with
 * `-uploads`, so what is rejected really disappears.
 */
export function createStorage({ endpoint, bucket, accessKeyId, secretAccessKey }: Options) {
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'us-east-1' });
  // Not `client.fetch`: it sends a Request, whose body loses its length in the `fetch` of Next, and the storage refuses it (411).
  const send = async (method: string, url: URL | string, init: { body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> } = {}) => {
    for (let retry = 0; ; retry += 1) {
      const { url: signed, headers } = await client.sign(url, { method, ...init });
      const response = await fetch(signed, { method, headers, body: init.body ?? null, cache: 'no-store', signal: AbortSignal.timeout(30_000) });
      if (retry === 2 || (response.status < 500 && response.status !== 429)) return response;
      await response.body?.cancel();
      await setTimeout(100 * 2 ** retry);
    }
  };
  const address = (key: string) => {
    if (!/^[\w-]+(\/[\w-]+)*$/.test(key)) throw new Error('Not a storage key');
    return new URL(`${endpoint.replace(/\/$/, '')}/${key.startsWith('uploads/') ? `${bucket}-uploads` : bucket}/${key}`);
  };
  const link = async (method: string, url: URL, headers?: Record<string, string>) => {
    url.searchParams.set('X-Amz-Expires', String(linkSeconds));
    return (await client.sign(url, { method, headers, aws: { signQuery: true, allHeaders: true } })).url;
  };
  const request = async (method: string, key: string, init: { body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> } = {}) => {
    const response = await send(method, address(key), init);
    if (response.ok) return response;
    // Only a missing file is an answer; a missing bucket is a mistake in the setup.
    if (response.status === 404 && !(await response.text()).includes('NoSuchBucket')) return undefined;
    throw new Error(`Storage answered ${response.status} to ${method}`);
  };
  return {
    /** The size and the type are part of the signature: the bucket refuses any other. */
    uploadLink: (key: string, type: string, size: number) => link('PUT', address(key), { 'content-type': type, 'content-length': String(size) }),
    downloadLink: (key: string, type: string, name: string, isSaved = false) => {
      const url = address(key);
      url.searchParams.set('response-content-type', type);
      // Only an image opens in the browser, unless it is asked for to be saved; the rest is downloaded.
      const place = type.startsWith('image/') && !isSaved ? 'inline' : 'attachment';
      url.searchParams.set('response-content-disposition', `${place}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`);
      url.searchParams.set('response-cache-control', 'private, max-age=300');
      return link('GET', url);
    },
    /** The content, or nothing if it is not there or passes the limit. */
    async read(key: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
      const response = await request('GET', key);
      const content = new Uint8Array(maxBytes);
      let length = 0;
      for await (const part of response?.body ?? []) {
        if (length + part.length > maxBytes) return undefined;
        content.set(part, length);
        length += part.length;
      }
      return response && content.slice(0, length);
    },
    has: async (key: string) => (await request('HEAD', key)) !== undefined,
    write: async (key: string, body: Uint8Array<ArrayBuffer>, type: string) => void (await request('PUT', key, { body, headers: { 'content-type': type } })),
    remove: async (key: string) => void (await request('DELETE', key)),
    /** Everything of a company, also the versions that the bucket keeps. Each kind of file has its folder, and inside, one for each company. */
    async eraseAll(organizationId: string): Promise<void> {
      if (!/^[0-9a-f-]{36}$/.test(organizationId)) throw new Error('Not a company');
      for (const name of [bucket, `${bucket}-uploads`]) {
        const place = `${endpoint.replace(/\/$/, '')}/${name}`;
        const call = async (method: string, url: string) => {
          const response = await send(method, url);
          if (!response.ok) throw new Error(`Storage answered ${response.status} to ${method}`);
          return response.text();
        };
        const folders = [...(await call('GET', `${place}?versions=&delimiter=%2F`)).matchAll(/<CommonPrefixes><Prefix>([\w-]+)\/<\/Prefix>/g)].map(([, folder]) => folder!);
        for (const folder of folders) {
          for (;;) {
            // What was already deleted is not listed again, so each turn asks from the start.
            const page = await call('GET', `${place}?versions=&prefix=${folder}%2F${organizationId}%2F`);
            const found = [...page.matchAll(/<(Version|DeleteMarker)>(.*?)<\/\1>/gs)].map(([, , one]) => [/<Key>(.*?)<\/Key>/.exec(one!)![1]!, /<VersionId>(.*?)<\/VersionId>/.exec(one!)?.[1]] as const);
            if (found.length === 0) break;
            for (const [key, version] of found) await call('DELETE', `${place}/${key}${version ? `?versionId=${encodeURIComponent(version)}` : ''}`);
          }
        }
      }
    },
  };
}

let shared: Storage | undefined;
export function storage(): Storage {
  const { STORAGE_ENDPOINT: endpoint, STORAGE_BUCKET: bucket, STORAGE_ACCESS_KEY: accessKeyId, STORAGE_SECRET_KEY: secretAccessKey } = process.env;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) throw new Error('The STORAGE_* variables are missing');
  return (shared ??= createStorage({ endpoint, bucket, accessKeyId, secretAccessKey }));
}
