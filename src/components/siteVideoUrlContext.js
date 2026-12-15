import { createContext } from 'react'
import { publishedVideoUrls } from '../data/sitePhotoRules.js'

// Turns the ID of the uploaded Home video into addresses the browser can
// load: { src, poster }. The public site uses the published-video routes;
// the admin preview provides its own (a draft's video is private until
// published).
export const SiteVideoUrlContext = createContext(publishedVideoUrls)
