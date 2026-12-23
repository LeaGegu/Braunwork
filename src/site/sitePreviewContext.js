import { createContext } from 'react'

// True where the public sections are only drawn as a picture (the admin
// Website page): nothing there plays or moves by itself.
export const SitePreviewContext = createContext(false)
