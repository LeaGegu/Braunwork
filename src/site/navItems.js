// The words of the top bar, in page order. Each is also the small label
// above its section, so the bar and the page always say the same.
export const navItems = [
  { id: 'services', label: 'Services' },
  { id: 'materials', label: 'Materials' },
  { id: 'projects', label: 'Projects' },
  { id: 'journey', label: 'Build Journey' },
  { id: 'process', label: 'Process' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
]

export const navLabel = (id) => navItems.find((item) => item.id === id)?.label ?? ''

// The parts of the About page, in page order (its small dot menu).
export const aboutParts = [
  { id: 'about-top', label: 'About' },
  { id: 'who', label: 'Who we are' },
  { id: 'story', label: 'Our story' },
  { id: 'vision', label: 'Vision and mission' },
  { id: 'values', label: 'Core values' },
  { id: 'team', label: 'Team' },
]
