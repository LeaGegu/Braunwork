// The Build Journey: how one project came about, in the photos chosen for
// its stages on the project's Website tab (bare shell, build-out, turnover)
// and, where the project has one, a before/after pair of the same spot.
// A project's page shows the places that have a photo (a pair, or at least
// two stages); the home page shows only a journey with all three stages.
// Each photo can have a description of its own; without one the standard
// sentence below stands there. The rules for the stored field are in
// shared/projectWebsiteSpec.js; this file holds the fixed words and turns a
// project into what the section shows. No React, no network.
import { projectJourneyComplete, projectJourneyShown } from '../../shared/projectWebsiteSpec.js'

export const journeyStageText = Object.freeze({
  plan: { title: 'Bare shell', text: 'The empty space, before anything is built.', alt: 'the bare shell' },
  site: { title: 'Build-out', text: 'Walls, floors, lights and fittings going in on site.', alt: 'the build-out' },
  turnover: { title: 'Turnover', text: 'The finished space, handed over to the client.', alt: 'the finished space' },
})

export const journeyCompareText = Object.freeze({
  title: 'Before / After',
  text: 'Drag the line across the picture to compare the same spot before and after.',
  // Under the home page's sample pair: two sample photos are not one spot.
  sampleText: 'Drag the line across the picture. A real project compares the same spot before and after.',
})

// The sentence under a stage or under the before/after pair: the project's
// own description, or the standard one while it has none.
export function journeyText(key, note = '') {
  const own = typeof note === 'string' ? note.trim() : ''
  if (own) return own
  return key === 'compare' ? journeyCompareText.text : journeyStageText[key].text
}

// What the section shows for a project: { stages, pair }, or null when the
// project has no Build Journey to show (none, or switched off).
// `photoUrl(id)` gives a photo's address (undefined while it is being
// fetched, null when it cannot be shown).
export function journeyOfProject(project, photoUrl) {
  const shown = projectJourneyShown(project)
  if (!shown) return null
  const name = project.title || 'Project'
  const photo = (id, what) => ({ src: photoUrl(id), alt: `${name} — ${what}` })
  return {
    stages: shown.stages.map(({ key, photo_id: id, note }) => ({
      key,
      title: journeyStageText[key].title,
      text: journeyText(key, note),
      photo: photo(id, journeyStageText[key].alt),
    })),
    pair: shown.pair
      ? {
        before: photo(shown.pair.before, 'before'),
        after: photo(shown.pair.after, 'after'),
        text: journeyText('compare', shown.pair.note),
      }
      : null,
  }
}

// The project whose journey the home page shows: the first published
// project that shows one with all three stages (the list comes newest
// first). A journey of two stages, or of a before/after pair alone, stays
// on its project's page. Null when no project has a whole one.
export function featuredJourneyProject(projects) {
  return (Array.isArray(projects) ? projects : [])
    .find((project) => projectJourneyShown(project) && projectJourneyComplete(project)) ?? null
}

// The heading and the sentence above a project's Build Journey. With a
// before/after pair and no stage there is nothing to choose: the pair's own
// sentence stands there.
export function journeyIntro(journey) {
  if (journey.stages.length === 0 && journey.pair) {
    return { main: 'Before', accent: 'and after.', text: journey.pair.text }
  }
  return { main: 'From groundbreaking', accent: 'to turnover.', text: 'How this project came about. Choose a stage to see it large.' }
}

// The three stages with the given photos ({ plan, site, turnover }, each a
// photo of src/data/sitePhotos.js or nothing) and, with a `before` and an
// `after` photo, the comparison as the fourth choice: the home page's
// stand-in until a published project shows a journey of its own.
export function journeyOfSamples(photos = {}) {
  return {
    stages: Object.keys(journeyStageText).map((key) => ({
      key,
      title: journeyStageText[key].title,
      text: journeyStageText[key].text,
      photo: photos[key] ?? null,
    })),
    pair: photos.before && photos.after
      ? { before: photos.before, after: photos.after, text: journeyCompareText.sampleText }
      : null,
  }
}
