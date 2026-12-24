import assert from 'node:assert/strict'
import test from 'node:test'
import { photoFocusPosition, publishedPhotoUrl, resolveMorePhotos, resolvePhotoSpot } from './sitePhotoRules.js'
import { websitePhotoFocus } from '../../shared/websiteContentSpec.js'

const id = '0b9d0c0e-3f1a-4c5e-9d2b-7a8e6f5d4c3b'
const sample = { src: '/assets/kitchen.jpg', alt: 'Sample photo: kitchen', sample: true }
const spot = { photo: sample, position: '60% 28%', size: '700%' }

test('a spot without an uploaded photo shows the built-in photo with the layout framing', () => {
  for (const entry of [undefined, null, { image: '', alt: '', focus: 'center' }, { image: '', alt: 'ignored', focus: 'top' }]) {
    assert.deepEqual(resolvePhotoSpot(spot, entry), { photo: sample, position: '60% 28%', size: '700%', uploaded: false })
  }
  // The layout sets no framing: none is added.
  assert.deepEqual(resolvePhotoSpot({ photo: sample }, undefined), { photo: sample, position: undefined, size: undefined, uploaded: false })
})

test('a published uploaded photo replaces the built-in one: no sample label, its own description and focus', () => {
  const shown = resolvePhotoSpot(spot, { image: id, alt: 'Kitchen with a stone island', focus: 'top' })
  assert.deepEqual(shown, {
    photo: { src: `/api/website/photos/${id}`, alt: 'Kitchen with a stone island', sample: false },
    position: '50% 0%',
    size: 'cover',
    uploaded: true,
  })
  assert.equal(publishedPhotoUrl(id), `/api/website/photos/${id}`)
  // Every focus word of the rules has a position.
  assert.deepEqual(Object.keys(photoFocusPosition).sort(), [...websitePhotoFocus].sort())
  assert.equal(resolvePhotoSpot(spot, { image: id, alt: '', focus: 'unknown' }).position, '50% 50%')
})

test('an uploaded photo that cannot be loaded, or has no address yet, falls back to the built-in photo', () => {
  const entry = { image: id, alt: 'Kitchen', focus: 'left' }
  assert.equal(resolvePhotoSpot(spot, entry, publishedPhotoUrl, true).photo, sample)
  assert.equal(resolvePhotoSpot(spot, entry, () => '').photo, sample)
  assert.equal(resolvePhotoSpot(spot, entry, (photoId) => `blob:${photoId}`).photo.src, `blob:${id}`)
})

test('a spot with no built-in photo (the team photo) is empty until a photo is published', () => {
  const team = { photo: null }
  assert.equal(resolvePhotoSpot(team, { image: '', alt: '', focus: 'center' }), null)
  assert.equal(resolvePhotoSpot(team, undefined), null)
  assert.equal(resolvePhotoSpot(team, { image: id, alt: 'The team', focus: 'center' }, publishedPhotoUrl, true), null)
  assert.equal(resolvePhotoSpot(team, { image: id, alt: 'The team', focus: 'center' }).photo.alt, 'The team')
})

test('further pictures: only uploaded ones, in their order, never a sample', () => {
  const other = '1c8e1d1f-4a2b-4d6f-8e3c-8b9f7a6e5d4c'
  const entries = [
    { image: id, alt: 'Pull-out pantry', focus: 'left' },
    { image: '', alt: 'never uploaded', focus: 'top' },
    { image: other, alt: '', focus: 'somewhere' },
  ]
  assert.deepEqual(resolveMorePhotos(entries), [
    { photo: { src: `/api/website/photos/${id}`, alt: 'Pull-out pantry', sample: false }, position: photoFocusPosition.left, size: 'cover', uploaded: true },
    { photo: { src: `/api/website/photos/${other}`, alt: '', sample: false }, position: photoFocusPosition.center, size: 'cover', uploaded: true },
  ])
  // A picture that could not be loaded is left out; the others stay.
  const failed = new Set([`/api/website/photos/${id}`])
  assert.deepEqual(resolveMorePhotos(entries, publishedPhotoUrl, failed).map((picture) => picture.photo.src), [`/api/website/photos/${other}`])
  // No address for a photo (the admin's picture is still loading): left out.
  assert.deepEqual(resolveMorePhotos(entries, () => null), [])
  // Content without the list, or with something else in its place.
  for (const value of [undefined, null, [], 'x', {}, [null, undefined, {}]]) assert.deepEqual(resolveMorePhotos(value), [])
})
