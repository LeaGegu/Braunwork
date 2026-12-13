import { createContext } from 'react'
import { publishedPhotoUrl } from '../data/sitePhotoRules.js'

// Turns the ID of an uploaded photo into an address the browser can load.
// The public site uses the published-photo route; the admin preview provides
// its own (photos of a draft are private until published).
export const SitePhotoUrlContext = createContext(publishedPhotoUrl)
