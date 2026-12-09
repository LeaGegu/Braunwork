import { useEffect, useState } from 'react'
import { builtInSiteContent, loadSiteContent } from '../data/siteContent.js'
import { SiteContentContext } from './siteContentContext.js'

// Loads the published Contact and Footer content once. Until it arrives, and
// whenever it can't be loaded, the built-in content is shown.
export function SiteContentProvider({ children }) {
  const [content, setContent] = useState(builtInSiteContent)

  useEffect(() => {
    const controller = new AbortController()
    loadSiteContent({ signal: controller.signal }).then((loaded) => {
      if (!controller.signal.aborted) {
        setContent(loaded)
      }
    })
    return () => controller.abort()
  }, [])

  return (
    <SiteContentContext.Provider value={content}>
      {children}
    </SiteContentContext.Provider>
  )
}

export default SiteContentProvider
