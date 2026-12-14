import crypto from 'node:crypto';
import sharp from 'sharp';

// Website Photos: uploaded photos for the fixed photo spots of the public
// website (the Photos document of the Website CMS names them by ID).
//
// Every upload is decoded and encoded again before it is stored, so only
// the picture itself survives: no camera data, no location (GPS), no
// comments, no embedded previews. Files live in a PRIVATE Storage bucket;
// the public website gets a photo only through the backend, and only while
// the published Photos document names it (routes/websitePublic.js).

export const WEBSITE_PHOTO_BUCKET = 'website-photos';
export const WEBSITE_PHOTO_MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const WEBSITE_PHOTO_UPLOAD_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);
export const WEBSITE_PHOTO_STORED_TYPE = 'image/webp';
// Longest side of a stored photo, and the smallest side accepted.
export const WEBSITE_PHOTO_MAX_EDGE = 2400;
export const WEBSITE_PHOTO_MIN_EDGE = 300;
const MAX_INPUT_PIXELS = 60_000_000;
const MAX_STORED_BYTES = 6 * 1024 * 1024;
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class WebsitePhotoError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'WebsitePhotoError';
    this.code = code;
  }
}

export function isWebsitePhotoId(value) {
  return typeof value === 'string' && idPattern.test(value);
}

// What the bytes are, judged by their first bytes only (never by a file
// name or by what the browser says): 'jpeg', 'png', 'webp' or null.
export function sniffImageType(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12) {
    return null;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') {
    return 'webp';
  }
  return null;
}

// Returns the cleaned photo: turned upright, scaled down to the longest
// side allowed, encoded fresh as WebP in the standard colour space. Throws
// WebsitePhotoError (PHOTO_INVALID, PHOTO_TOO_SMALL, PHOTO_TOO_LARGE).
export async function processWebsitePhoto(bytes) {
  const type = sniffImageType(bytes);
  if (!type) {
    throw new WebsitePhotoError('PHOTO_INVALID', 'The file is not a JPEG, PNG or WebP photo.');
  }
  if (bytes.length > WEBSITE_PHOTO_MAX_UPLOAD_BYTES) {
    throw new WebsitePhotoError('PHOTO_TOO_LARGE', 'The photo file is too large.');
  }
  let result;
  try {
    const source = sharp(bytes, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true });
    const metadata = await source.metadata();
    if (metadata.format !== type) {
      throw new WebsitePhotoError('PHOTO_INVALID', 'The file is not a JPEG, PNG or WebP photo.');
    }
    result = await source
      .rotate() // upright, from the camera's orientation note (which is then dropped)
      .resize({ width: WEBSITE_PHOTO_MAX_EDGE, height: WEBSITE_PHOTO_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .webp({ quality: 82 })
      .timeout({ seconds: 30 })
      .toBuffer({ resolveWithObject: true });
  } catch (error) {
    if (error instanceof WebsitePhotoError) {
      throw error;
    }
    throw new WebsitePhotoError('PHOTO_INVALID', 'The file could not be read as a photo.');
  }
  const { data, info } = result;
  if (Math.min(info.width, info.height) < WEBSITE_PHOTO_MIN_EDGE) {
    throw new WebsitePhotoError('PHOTO_TOO_SMALL', 'The photo is too small.');
  }
  if (data.length > MAX_STORED_BYTES) {
    throw new WebsitePhotoError('PHOTO_TOO_LARGE', 'The photo is too large after processing.');
  }
  return { data, width: info.width, height: info.height };
}

async function toBuffer(object) {
  if (Buffer.isBuffer(object)) {
    return object;
  }
  if (object instanceof Uint8Array) {
    return Buffer.from(object);
  }
  if (object && typeof object.arrayBuffer === 'function') {
    return Buffer.from(await object.arrayBuffer());
  }
  return null;
}

function isNotFound(error) {
  const status = Number(error?.status ?? error?.statusCode);
  const text = `${error?.message ?? ''} ${error?.error ?? ''}`;
  return status === 404 || /not found/i.test(text);
}

function isAlreadyExists(error) {
  const status = Number(error?.status ?? error?.statusCode);
  const text = `${error?.message ?? ''} ${error?.error ?? ''}`;
  return status === 409 || /already exists|duplicate/i.test(text);
}

// storageClient: the service-role Storage client (supabaseAdmin.storage).
// Keeps recently served photos in memory (cacheBytes) so the website does
// not fetch the same file from Storage on every page view.
export function createWebsitePhotoStore({
  storageClient,
  bucket = WEBSITE_PHOTO_BUCKET,
  cacheBytes = 96 * 1024 * 1024,
  newId = () => crypto.randomUUID(),
  process: processPhoto = processWebsitePhoto,
} = {}) {
  if (!storageClient) {
    throw new Error('A storage client is required.');
  }
  let bucketReady = null;
  const cache = new Map(); // id -> Buffer, least recently used first
  let cached = 0;

  // The bucket must exist and must be private. It is created (private,
  // WebP only) the first time it is needed; a public bucket is refused.
  async function ensureBucket() {
    const found = await storageClient.getBucket(bucket);
    if (found.data) {
      if (found.data.public !== false) {
        throw new WebsitePhotoError('PHOTO_BUCKET_PUBLIC', 'The photo storage is not private.');
      }
      return;
    }
    if (found.error && !isNotFound(found.error)) {
      throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
    }
    const created = await storageClient.createBucket(bucket, {
      public: false,
      fileSizeLimit: MAX_STORED_BYTES,
      allowedMimeTypes: [WEBSITE_PHOTO_STORED_TYPE],
    });
    if (created.error && !isAlreadyExists(created.error)) {
      throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
    }
    const again = await storageClient.getBucket(bucket);
    if (!again.data || again.data.public !== false) {
      throw new WebsitePhotoError(again.data ? 'PHOTO_BUCKET_PUBLIC' : 'PHOTO_STORAGE', 'Photo storage is unavailable.');
    }
  }
  function bucketIsReady() {
    if (!bucketReady) {
      bucketReady = ensureBucket().catch((error) => {
        bucketReady = null; // try again next time
        throw error;
      });
    }
    return bucketReady;
  }

  function remember(id, data) {
    if (data.length > cacheBytes) {
      return;
    }
    if (cache.has(id)) {
      cached -= cache.get(id).length;
      cache.delete(id);
    }
    cache.set(id, data);
    cached += data.length;
    for (const [oldest, bytes] of cache) {
      if (cached <= cacheBytes) {
        break;
      }
      cache.delete(oldest);
      cached -= bytes.length;
    }
  }

  return {
    // Cleans and stores one upload. Returns { id, width, height, bytes }.
    async save(bytes) {
      const photo = await processPhoto(bytes);
      await bucketIsReady();
      const id = newId();
      if (!isWebsitePhotoId(id)) {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      let result;
      try {
        result = await storageClient.from(bucket).upload(`${id}.webp`, photo.data, {
          contentType: WEBSITE_PHOTO_STORED_TYPE,
          upsert: false,
          cacheControl: '3600',
        });
      } catch {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      if (result?.error) {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      remember(id, photo.data);
      return { id, width: photo.width, height: photo.height, bytes: photo.data.length };
    },

    // The stored photo, or null when there is none with this ID. Throws
    // WebsitePhotoError('PHOTO_STORAGE') when Storage cannot be reached.
    async read(id) {
      if (!isWebsitePhotoId(id)) {
        return null;
      }
      const hit = cache.get(id);
      if (hit) {
        cache.delete(id);
        cache.set(id, hit); // most recently used
        return hit;
      }
      let result;
      try {
        result = await storageClient.from(bucket).download(`${id}.webp`);
      } catch {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      if (result?.error || !result?.data) {
        if (isNotFound(result?.error)) {
          return null;
        }
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      const data = await toBuffer(result.data);
      // Only what this service stored is ever sent on.
      if (!data || sniffImageType(data) !== 'webp') {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      remember(id, data);
      return data;
    },

    // Deletes one stored photo. Used for project photos only: website
    // photos are never deleted (older versions of a page may name them).
    // A file that is already gone counts as removed.
    async remove(id) {
      if (!isWebsitePhotoId(id)) {
        return;
      }
      if (cache.has(id)) {
        cached -= cache.get(id).length;
        cache.delete(id);
      }
      let result;
      try {
        result = await storageClient.from(bucket).remove([`${id}.webp`]);
      } catch {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
      if (result?.error && !isNotFound(result.error)) {
        throw new WebsitePhotoError('PHOTO_STORAGE', 'Photo storage is unavailable.');
      }
    },
  };
}

// The IDs of the uploaded photos a Photos document names.
export function photoIdsOf(photosContent) {
  const ids = new Set();
  if (photosContent && typeof photosContent === 'object') {
    for (const spots of Object.values(photosContent)) {
      if (!Array.isArray(spots)) {
        continue;
      }
      for (const spot of spots) {
        if (isWebsitePhotoId(spot?.image)) {
          ids.add(spot.image);
        }
      }
    }
  }
  return ids;
}
