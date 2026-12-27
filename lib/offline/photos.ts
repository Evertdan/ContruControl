import { detectFileType, fileTypes, maxImageSide, type FileType } from '../../core/files/domain/file-type.ts';
import type { LocalStore, Stores } from './store.ts';
import { request } from './store.ts';

/** A file ready to upload: small, and without what the phone hides in it. */
export type Prepared = { name: string; type: FileType; bytes: ArrayBuffer; captured_at?: string; latitude?: number; longitude?: number };
/** What has the file: an expense or income, a daily log, the gallery of a project, a delivery, or a failure. */
export type Owner = { transaction_id: string } | { reception_id: string } | { equipment_event_id: string } | { daily_log_id: string } | { project_id: string };
/** What a photo shows. All of it is optional. */
export type Details = { description?: string; place?: string; budget_category_id?: string };
export type Photo = Prepared & Details & { id: string; transaction_id?: string; reception_id?: string; equipment_event_id?: string; daily_log_id?: string; project_id?: string; error?: string | undefined };

/** What the person can do something about. */
export class FileProblem extends Error {}

/** Draws it again, straight and up to 1600 px: a new image has no place, phone nor any other hidden data. */
async function compress(file: Blob): Promise<ArrayBuffer> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new FileProblem('No pudimos abrir esta imagen. Usa una foto JPG o PNG.'); });
  try {
    for (let side = maxImageSide; side >= 400; side = Math.round(side * 0.75)) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))];
      const brush = canvas.getContext('2d')!;
      brush.fillStyle = 'white'; // JPEG has no transparency: without this it turns black
      brush.fillRect(0, 0, canvas.width, canvas.height);
      brush.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7, 0.55]) {
        const small = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
        if (small && small.size <= fileTypes['image/jpeg']) return await small.arrayBuffer();
      }
    }
  } finally {
    image.close();
  }
  throw new FileProblem('No pudimos reducir esta imagen. Intenta con otra.');
}

/** Prepares a photo, a PDF or an XML, from the camera, the gallery or a computer. */
export async function prepareFile(file: File): Promise<Prepared> {
  const name = file.name.trim().slice(-200) || 'Comprobante';
  const type = detectFileType(new Uint8Array(await file.slice(0, 32).arrayBuffer()));
  if (type === 'application/pdf' || type === 'application/xml') {
    if (file.size > fileTypes[type]) throw new FileProblem('El archivo pesa más de 10 MB.');
    return { name, type, bytes: await file.arrayBuffer() };
  }
  if (!type && !file.type.startsWith('image/')) throw new FileProblem('Usa una foto, un PDF o un XML.');
  return { name: `${name.replace(/\.[^.]*$/, '')}.jpg`, type: 'image/jpeg', bytes: await compress(file), captured_at: new Date(file.lastModified).toISOString() };
}

export const ownerOf = ({ transaction_id, daily_log_id, project_id, reception_id, equipment_event_id }: Photo) => transaction_id ?? reception_id ?? equipment_event_id ?? daily_log_id ?? project_id!;

/** Where the phone is, only if the person asked to save it and allowed it. For the camera: a photo of the gallery was taken elsewhere. */
export const currentPlace = (): Promise<Pick<Prepared, 'latitude' | 'longitude'>> =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({});
    const rounded = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
    navigator.geolocation.getCurrentPosition(({ coords }) => resolve({ latitude: rounded(coords.latitude), longitude: rounded(coords.longitude) }), () => resolve({}), { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  });

/** Within the transaction that saves the capture, so both stay or neither does. */
export async function addPhotos(stores: Stores, owner: Owner, files: Prepared[]) {
  for (const file of files) await request(stores('blobs').add({ ...file, id: crypto.randomUUID(), ...owner } satisfies Photo));
}
/** Adds receipts to a movement that was already saved. */
export const attach = (store: LocalStore, transactionId: string, files: Prepared[]) => store.write(['blobs'], (stores) => addPhotos(stores, { transaction_id: transactionId }, files));

/** Adds photos to the gallery of a project. They wait in the phone until there is a signal. */
export async function addToGallery(store: LocalStore, projectId: string, files: Prepared[], { description, place, budget_category_id }: Details = {}): Promise<void> {
  if (files.some(({ type }) => !type.startsWith('image/'))) throw new FileProblem('Aquí solo se admiten fotos.');
  const details = Object.fromEntries(Object.entries({ description: description?.trim(), place: place?.trim(), budget_category_id }).filter(([, value]) => value)) as Details;
  if ([details.description, details.place].some((one) => one && one.length > 200)) throw new FileProblem('Escribe hasta 200 letras.');
  await store.write(['blobs'], (stores) => addPhotos(stores, { project_id: projectId }, files.map((file) => ({ ...file, ...details }))));
}

/** The log that this phone started joined the one that another person already had. */
export async function movePhotos(stores: Stores, from: string, to: string) {
  for (const key of await request(stores('blobs').getAllKeys())) {
    const photo: Photo = await request(stores('blobs').get(key));
    if (photo.daily_log_id === from) await request(stores('blobs').put({ ...photo, daily_log_id: to }));
  }
}

/** The receipts that are still in the phone. One with `error` waits for the person. */
export const listPhotos = (store: LocalStore): Promise<Photo[]> => store.read(['blobs'], (stores) => request(stores('blobs').getAll()));
/** One by one, because together they may not fit in the memory of the phone. */
export const photoIds = (store: LocalStore) => store.read(['blobs'], async (stores) => (await request(stores('blobs').getAllKeys())) as string[]);
export const findPhoto = (store: LocalStore, id: string): Promise<Photo | undefined> => store.read(['blobs'], (stores) => request(stores('blobs').get(id)));
export const forgetPhoto = (store: LocalStore, id: string) => store.write(['blobs'], (stores) => request(stores('blobs').delete(id)));
/** Keeps why the server refused it; without a reason, it will be sent again. */
export const markPhoto = (store: LocalStore, id: string, error?: string) =>
  store.write(['blobs'], async (stores) => {
    const photo: Photo | undefined = await request(stores('blobs').get(id));
    if (photo) await request(stores('blobs').put({ ...photo, error }));
  });
