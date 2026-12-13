// The fixed photo spots of the public website, section by section, in the
// order the Photos document of Website Management lists them
// (shared/websiteContentSpec.js). Each spot has the photo the layout ships
// with (see sitePhotos.js: sample stock photos carry a visible label) and
// how that photo is framed. A spot shows an uploaded photo instead once one
// is published for it (sitePhotoRules.js). The admin form names the spots in
// the same order (src/admin/websiteManagement.js).
import { sitePhotos } from './sitePhotos.js'

export const sitePhotoSpots = Object.freeze({
  home_slides: [
    { photo: sitePhotos.heroDuskHouse, position: '62% 60%' },
    { photo: sitePhotos.kitchenDark, position: '60% 28%' },
    { photo: sitePhotos.closetIsland, position: '62% 50%' },
    { photo: sitePhotos.vanityWood, position: '40% 60%' },
  ],
  home_cards: [
    { photo: sitePhotos.kitchenDark, position: '50% 30%' },
    { photo: sitePhotos.closetIsland, position: '72% 50%' },
    { photo: sitePhotos.vanityWood, position: '30% 70%' },
  ],
  about: [
    { photo: sitePhotos.darkFacade },
    { photo: sitePhotos.constructionSite },
    { photo: sitePhotos.bedroomDark, decorative: true },
    // No built-in photo: the section shows a placeholder until one is published.
    { photo: null },
  ],
  services: [
    { photo: sitePhotos.kitchenBright, position: '50% 60%' },
    { photo: sitePhotos.closetIsland, position: '65% 50%' },
    { photo: sitePhotos.vanityFloating, position: '62% 50%' },
    { photo: sitePhotos.tvWall, position: '50% 50%' },
    { photo: sitePhotos.countertopDetail, position: '50% 72%' },
    { photo: sitePhotos.commercialInterior, position: '62% 50%' },
  ],
  // Close-up crops of sample photos that illustrate the listed materials.
  materials: [
    { photo: sitePhotos.kitchenDark, size: '700%', position: '55.8% 20%' },
    { photo: sitePhotos.kitchenDark, size: '700%', position: '75.3% 1%' },
    { photo: sitePhotos.kitchenDark, size: '700%', position: '31.2% 33.1%' },
    { photo: sitePhotos.wardrobeGlass, size: '380%', position: '47% 45%' },
    { photo: sitePhotos.countertopDetail, size: '420%', position: '25% 70%' },
    { photo: sitePhotos.vanityWood, size: '360%', position: '30% 66%' },
  ],
  process: [{ photo: sitePhotos.blueprint }],
  reviews: [{ photo: sitePhotos.livingStone }],
  contact: [{ photo: sitePhotos.kitchenDark, decorative: true }],
})
