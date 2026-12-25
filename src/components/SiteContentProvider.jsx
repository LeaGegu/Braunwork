import { useEffect, useState } from 'react'
import { builtInSiteContent, loadSiteContent } from '../data/siteContent.js'
import { SiteContentContext } from './siteContentContext.js'
import { SiteContentReadyContext } from './siteContentReadyContext.js'

// Loads the published content once. Until it arrives, and whenever it can't
// be loaded, the built-in content is shown; `ready` (siteContentReadyContext)
// turns true once the loading has ended either way.
export function SiteContentProvider({ children }) {
  const [content, setContent] = useState(builtInSiteContent)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    loadSiteContent({ signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) {
        setContent(loaded)
        setReady(true)
      }
    })
    return () => controller.abort()
  }, [])

  return (
    <SiteContentContext.Provider value={content}>
      <SiteContentReadyContext.Provider value={ready}>
        {children}
      </SiteContentReadyContext.Provider>
    </SiteContentContext.Provider>
  )
}

export default SiteContentProvider
