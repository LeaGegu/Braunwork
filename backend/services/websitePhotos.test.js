import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import {
  createWebsitePhotoStore,
  isWebsitePhotoId,
  photoIdsOf,
  processWebsitePhoto,
  sniffImageType,
  WEBSITE_PHOTO_BUCKET,
  WEBSITE_PHOTO_MAX_EDGE,
  WebsitePhotoError,
} from './websitePhotos.js';

const idA = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b';
const idB = '5e0f3c1a-7b2d-4e6f-8a9b-0c1d2e3f4a5b';

// A test picture: left half red, right half blue (so a rotation shows).
async function picture({ width = 1200, height = 800, format = 'jpeg', exif, orientation, alpha = false } = {}) {
  const half = Math.floor(width / 2);
  let image = sharp({ create: { width, height, channels: alpha ? 4 : 3, background: alpha ? { r: 200, g: 0, b: 0, alpha: 0.5 } : { r: 200, g: 0, b: 0 } } })
    .composite([{ input: { create: { width: width - half, height, channels: 3, background: { r: 0, g: 0, b: 200 } } }, left: half, top: 0 }]);
  if (exif) image = image.withExif(exif);
  if (orientation) image = image.withMetadata({ orientation });
  return image[format]().toBuffer();
}
const gps = {
  IFD0: { Make: 'TestCam', Model: 'Secret Model 9', Artist: 'Private Person', Copyright: 'Private Person' },
  IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '14/1 19/1 30/1', GPSLongitudeRef: 'E', GPSLongitude: '120/1 56/1 15/1' },
};
const rejects = (promise, code) => assert.rejects(promise, (error) => error instanceof WebsitePhotoError && error.code === code);

test('what a file is, is judged by its first bytes', async () => {
  assert.equal(sniffImageType(await picture()), 'jpeg');
  assert.equal(sniffImageType(await picture({ format: 'png' })), 'png');
  assert.equal(sniffImageType(await picture({ format: 'webp' })), 'webp');
  assert.equal(sniffImageType(await picture({ format: 'gif' })), null);
  assert.equal(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
  assert.equal(sniffImageType(Buffer.from('<!doctype html><html></html>')), null);
  assert.equal(sniffImageType(Buffer.alloc(0)), null);
  assert.equal(sniffImageType('not bytes'), null);
});

test('location and camera data never survive: the stored photo is a fresh WebP with no metadata', async () => {
  const original = await picture({ exif: gps });
  const before = await sharp(original).metadata();
  assert.ok(before.exif?.length > 100, 'the test picture carries EXIF data');
  assert.ok(original.includes(Buffer.from('Secret Model 9')) && original.includes(Buffer.from('Private Person')));

  const stored = await processWebsitePhoto(original);
  const after = await sharp(stored.data).metadata();
  assert.equal(after.format, 'webp');
  assert.equal(after.exif, undefined);
  assert.equal(after.xmp, undefined);
  assert.equal(after.icc, undefined);
  assert.equal(after.iptc, undefined);
  for (const secret of ['Secret Model 9', 'Private Person', 'TestCam', 'GPS', 'Exif']) {
    assert.equal(stored.data.includes(Buffer.from(secret)), false, secret);
  }
  assert.deepEqual([stored.width, stored.height], [1200, 800]);
  assert.equal(sniffImageType(stored.data), 'webp');
});

test('PNG and WebP uploads are cleaned the same way; see-through areas become white', async () => {
  for (const format of ['png', 'webp']) {
    const stored = await processWebsitePhoto(await picture({ format, exif: gps, alpha: format === 'png' }));
    const after = await sharp(stored.data).metadata();
    assert.equal(after.format, 'webp', format);
    assert.equal(after.exif, undefined, format);
    assert.equal(after.hasAlpha, false, format);
  }
});

test('a photo taken sideways is turned upright, and the note about it is dropped', async () => {
  // Orientation 6: the camera was turned; the picture must be rotated a quarter turn.
  const stored = await processWebsitePhoto(await picture({ width: 1200, height: 800, orientation: 6 }));
  assert.deepEqual([stored.width, stored.height], [800, 1200]);
  const after = await sharp(stored.data).metadata();
  assert.equal(after.orientation, undefined);
  // Red was on the left; after the turn it is at the top.
  const { data } = await sharp(stored.data).extract({ left: 400, top: 100, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 150 && data[2] < 80, `top pixel ${[...data]}`);
});

test('large photos are scaled down to the longest side allowed; small ones are not enlarged', async () => {
  const wide = await processWebsitePhoto(await picture({ width: 4800, height: 1200 }));
  assert.deepEqual([wide.width, wide.height], [WEBSITE_PHOTO_MAX_EDGE, 600]);
  const tall = await processWebsitePhoto(await picture({ width: 1000, height: 5000 }));
  assert.deepEqual([tall.width, tall.height], [480, WEBSITE_PHOTO_MAX_EDGE]);
  const small = await processWebsitePhoto(await picture({ width: 640, height: 480 }));
  assert.deepEqual([small.width, small.height], [640, 480]);
});

test('what is not a usable photo is refused', async () => {
  await rejects(processWebsitePhoto(await picture({ format: 'gif' })), 'PHOTO_INVALID');
  await rejects(processWebsitePhoto(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"></svg>')), 'PHOTO_INVALID');
  await rejects(processWebsitePhoto(Buffer.from('plain text, renamed to photo.jpg')), 'PHOTO_INVALID');
  await rejects(processWebsitePhoto(null), 'PHOTO_INVALID');
  // The first bytes say JPEG, the rest is not one.
  await rejects(processWebsitePhoto(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)])), 'PHOTO_INVALID');
  // Cut off in the middle.
  const whole = await picture();
  await rejects(processWebsitePhoto(whole.subarray(0, Math.floor(whole.length / 2))), 'PHOTO_INVALID');
  // Too small to be a website photo.
  await rejects(processWebsitePhoto(await picture({ width: 900, height: 200 })), 'PHOTO_TOO_SMALL');
});

function fakeStorage({ bucket = undefined, uploadError = null, removeError = null } = {}) {
  const calls = [];
  const files = new Map();
  const state = { bucket };
  return {
    calls,
    files,
    state,
    client: {
      async getBucket(name) {
        calls.push(['getBucket', name]);
        return state.bucket ? { data: state.bucket, error: null } : { data: null, error: { status: 404, message: 'Bucket not found' } };
      },
      async createBucket(name, options) {
        calls.push(['createBucket', name, options]);
        state.bucket = { id: name, name, public: options.public };
        return { data: { name }, error: null };
      },
      from(name) {
        return {
          async upload(path, data, options) {
            calls.push(['upload', name, path, options]);
            if (uploadError) return { data: null, error: uploadError };
            files.set(path, data);
            return { data: { path }, error: null };
          },
          async download(path) {
            calls.push(['download', name, path]);
            return files.has(path)
              ? { data: new Blob([files.get(path)]), error: null }
              : { data: null, error: { status: 404, message: 'Object not found' } };
          },
          async remove(paths) {
            calls.push(['remove', name, paths]);
            if (removeError) return { data: null, error: removeError };
            for (const path of paths) files.delete(path);
            return { data: paths.map((path) => ({ name: path })), error: null };
          },
        };
      },
    },
  };
}

test('store: creates a private bucket once, stores the cleaned photo under a new ID, serves it from memory', async () => {
  const storage = fakeStorage();
  const store = createWebsitePhotoStore({ storageClient: storage.client, newId: () => idA });
  const saved = await store.save(await picture({ exif: gps }));
  assert.deepEqual({ id: saved.id, width: saved.width, height: saved.height }, { id: idA, width: 1200, height: 800 });
  assert.equal(saved.bytes, storage.files.get(`${idA}.webp`).length);
  assert.deepEqual(storage.calls.map((call) => call[0]), ['getBucket', 'createBucket', 'getBucket', 'upload']);
  const created = storage.calls[1];
  assert.equal(created[1], WEBSITE_PHOTO_BUCKET);
  assert.equal(created[2].public, false);
  assert.deepEqual(created[2].allowedMimeTypes, ['image/webp']);
  const upload = storage.calls[3];
  assert.deepEqual([upload[1], upload[2]], [WEBSITE_PHOTO_BUCKET, `${idA}.webp`]);
  assert.equal(upload[3].upsert, false);
  assert.equal(upload[3].contentType, 'image/webp');
  // What was stored is the cleaned photo, not the upload.
  assert.equal(sniffImageType(storage.files.get(`${idA}.webp`)), 'webp');
  assert.equal(storage.files.get(`${idA}.webp`).includes(Buffer.from('Private Person')), false);
  // Reading it back does not ask Storage again.
  const before = storage.calls.length;
  assert.deepEqual(await store.read(idA), storage.files.get(`${idA}.webp`));
  assert.equal(storage.calls.length, before);
  // The bucket is checked once only.
  await store.save(await picture());
  assert.equal(storage.calls.filter((call) => call[0] === 'getBucket').length, 2);
});

test('store: a public bucket is refused; nothing is uploaded', async () => {
  const storage = fakeStorage({ bucket: { id: WEBSITE_PHOTO_BUCKET, public: true } });
  const store = createWebsitePhotoStore({ storageClient: storage.client });
  await rejects(store.save(await picture()), 'PHOTO_BUCKET_PUBLIC');
  assert.equal(storage.calls.some((call) => call[0] === 'upload'), false);
  // Checked again next time (not remembered as fine).
  storage.state.bucket = { id: WEBSITE_PHOTO_BUCKET, public: false };
  assert.ok((await store.save(await picture())).id);
});

test('store: an invalid upload never reaches Storage; a Storage failure is reported as such', async () => {
  const storage = fakeStorage();
  const store = createWebsitePhotoStore({ storageClient: storage.client });
  await rejects(store.save(Buffer.from('not a photo at all')), 'PHOTO_INVALID');
  assert.equal(storage.calls.length, 0);
  const failing = fakeStorage({ uploadError: { status: 500, message: 'boom' } });
  await rejects(createWebsitePhotoStore({ storageClient: failing.client }).save(await picture()), 'PHOTO_STORAGE');
});

test('store: reading: unknown and malformed IDs give nothing; only stored WebP data is passed on; the memory has a limit', async () => {
  const storage = fakeStorage({ bucket: { id: WEBSITE_PHOTO_BUCKET, public: false } });
  const store = createWebsitePhotoStore({ storageClient: storage.client, cacheBytes: 1 });
  assert.equal(await store.read(idB), null);
  for (const bad of ['', 'x', `${idA}.webp`, `../${idA}`, idA.toUpperCase(), null, undefined, 5]) {
    assert.equal(await store.read(bad), null);
  }
  assert.equal(storage.calls.filter((call) => call[0] === 'download').length, 1);
  // Something else under a photo's name is never served.
  storage.files.set(`${idB}.webp`, Buffer.from('<html>not a photo</html>'));
  await rejects(store.read(idB), 'PHOTO_STORAGE');
  // With a tiny memory limit every read goes to Storage.
  const photo = (await processWebsitePhoto(await picture())).data;
  storage.files.set(`${idA}.webp`, photo);
  assert.deepEqual(await store.read(idA), photo);
  assert.deepEqual(await store.read(idA), photo);
  assert.equal(storage.calls.filter((call) => call[0] === 'download' && call[2] === `${idA}.webp`).length, 2);
});

test('store: a bucket of its own (project photos); removing deletes the file and forgets it', async () => {
  const storage = fakeStorage();
  const store = createWebsitePhotoStore({ storageClient: storage.client, bucket: 'project-photos', newId: () => idA });
  await store.save(await picture());
  assert.deepEqual(storage.calls[1].slice(0, 2), ['createBucket', 'project-photos']);
  assert.equal(storage.calls[1][2].public, false);
  await store.remove(idA);
  assert.deepEqual(storage.calls.at(-1), ['remove', 'project-photos', [`${idA}.webp`]]);
  assert.equal(storage.files.size, 0);
  // Not served from memory afterwards: Storage is asked, and has nothing.
  assert.equal(await store.read(idA), null);
  assert.equal(storage.calls.at(-1)[0], 'download');
  // A malformed ID never reaches Storage; a Storage failure is reported.
  const before = storage.calls.length;
  await store.remove('../secret');
  assert.equal(storage.calls.length, before);
  const broken = createWebsitePhotoStore({ storageClient: fakeStorage({ removeError: { status: 500, message: 'down' } }).client });
  await rejects(broken.remove(idB), 'PHOTO_STORAGE');
});

test('photo IDs: the lower-case form only; the IDs a Photos document names', () => {
  assert.equal(isWebsitePhotoId(idA), true);
  for (const bad of [idA.toUpperCase(), `${idA} `, idA.replaceAll('-', ''), '', null, 7]) assert.equal(isWebsitePhotoId(bad), false);
  const content = {
    home_slides: [{ image: idA, alt: 'A', focus: 'top' }, { image: '', alt: '', focus: 'center' }],
    about: [{ image: idB, alt: '', focus: 'center' }, { image: idA, alt: '', focus: 'center' }, { image: 'photo.jpg' }, null],
    other: 'text',
  };
  assert.deepEqual([...photoIdsOf(content)].sort(), [idA, idB].sort());
  assert.deepEqual([...photoIdsOf(null)], []);
  assert.deepEqual([...photoIdsOf('x')], []);
});
