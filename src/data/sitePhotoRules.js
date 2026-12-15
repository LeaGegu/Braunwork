// How a photo spot is shown (no image files are imported here, so these
// rules can be tested on their own). The spots themselves, with the photos
// the layout ships with, are in sitePhotoSpots.js.

// Which part of an uploaded photo stays visible when a spot crops it.
export const photoFocusPosition = Object.freeze({
  center: '50% 50%',
  top: '50% 0%',
  bottom: '50% 100%',
  left: '0% 50%',
  right: '100% 50%',
})

// Where a published photo is served from (the backend sends only photos that
// are part of the published Photos document).
export const publishedPhotoUrl = (id) => `/api/website/photos/${id}`

// The same for the published Home video and its still picture.
export const publishedVideoUrls = (id) => ({
  src: `/api/website/videos/${id}`,
  poster: `/api/website/videos/${id}/poster`,
})

// One spot as the pages use it: { photo: { src, alt, sample }, position,
// size, uploaded }, or null when the spot has neither an uploaded nor a
// built-in photo. `spot` is the layout's spot ({ photo, position, size });
// `entry` is its entry in the Photos document ({ image, alt, focus });
// `failed` says the uploaded photo could not be loaded.
export function resolvePhotoSpot(spot, entry, urlOf = publishedPhotoUrl, failed = false) {
  if (entry?.image && !failed) {
    const src = urlOf(entry.image)
    if (src) {
      return {
        photo: { src, alt: entry.alt ?? '', sample: false },
        position: photoFocusPosition[entry.focus] ?? photoFocusPosition.center,
        size: 'cover',
        uploaded: true,
      }
    }
  }
  if (!spot?.photo) {
    return null
  }
  // Built-in photos keep the framing the layout gives them (position and
  // size are set only where the layout sets them).
  return { photo: spot.photo, position: spot.position, size: spot.size, uploaded: false }
}
