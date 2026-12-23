// The Build Journey: how one project came about, in the photos chosen for
// its stages on the project's Website tab (plan, work on site, turnover)
// and, where the project has one, a before/after pair of the same spot.
// The rules for the stored field are in shared/projectWebsiteSpec.js; this
// file holds the fixed words and turns a project into what the section
// shows. No React, no network.
import { projectJourneyShown } from '../../shared/projectWebsiteSpec.js'

export const journeyStageText = Object.freeze({
  plan: { title: 'Plan', text: 'The drawings and measurements, agreed before work begins.', alt: 'the plan' },
  site: { title: 'On site', text: 'Construction and installation on site.', alt: 'work on site' },
  turnover: { title: 'Turnover', text: 'The finished space, handed over to the client.', alt: 'the finished space' },
})

export const journeyCompareText = Object.freeze({
  title: 'Before / After',
  text: 'Drag the line across the picture to compare the same spot before and after.',
})

// What the section shows for a project: { stages, pair }, or null when the
// project has no Build Journey. `photoUrl(id)` gives a photo's address
// (undefined while it is being fetched, null when it cannot be shown).
export function journeyOfProject(project, photoUrl) {
  const shown = projectJourneyShown(project)
  if (!shown) return null
  const name = project.title || 'Project'
  const photo = (id, what) => ({ src: photoUrl(id), alt: `${name} — ${what}` })
  return {
    stages: shown.stages.map(({ key, photo_id: id }) => ({
      key,
      title: journeyStageText[key].title,
      text: journeyStageText[key].text,
      photo: photo(id, journeyStageText[key].alt),
    })),
    pair: shown.pair
      ? { before: photo(shown.pair.before, 'before'), after: photo(shown.pair.after, 'after') }
      : null,
  }
}

// The project whose journey the home page shows: the first published
// project that has one (the list comes newest first). Null when none has.
export function featuredJourneyProject(projects) {
  return (Array.isArray(projects) ? projects : []).find((project) => projectJourneyShown(project)) ?? null
}

// The three stages with the given photos ({ plan, site, turnover }, each a
// photo of src/data/sitePhotos.js or nothing): the home page's stand-in
// until a published project has a journey of its own.
export function journeyOfSamples(photos = {}) {
  return {
    stages: Object.keys(journeyStageText).map((key) => ({
      key,
      title: journeyStageText[key].title,
      text: journeyStageText[key].text,
      photo: photos[key] ?? null,
    })),
    pair: null,
  }
}
