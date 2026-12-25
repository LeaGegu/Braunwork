import { createContext } from 'react'

// False while the published content is still being fetched (the page then
// shows the built-in content). A page whose address depends on the content
// (a service or a material group) waits for it, so it never shows sample
// photos for a moment or says "not found" before the content has arrived.
// Outside the provider (the admin's pictures of the sections) it is true.
export const SiteContentReadyContext = createContext(true)
