import { createContext } from 'react'
import { builtInSiteContent } from '../data/siteContent.js'

// Defaults to the built-in content, so Contact and Footer still render
// correctly even outside the provider.
export const SiteContentContext = createContext(builtInSiteContent)
