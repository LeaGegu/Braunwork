import { useContext } from 'react'
import { SiteContentContext } from './siteContentContext.js'

export function useSiteContent() {
  return useContext(SiteContentContext)
}
