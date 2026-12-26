export const navigationGroups = ['Overview', 'Business', 'Administration']

// `planned: true` marks modules that are not built yet. Their routes show a
// clearly labelled placeholder page (see plannedModules.js).
const navigationItems = [
  { label: 'Dashboard', icon: 'dashboard', to: '/admin', group: 'Overview' },
  {
    label: 'Inquiry Management',
    icon: 'inbox',
    to: '/admin/inquiries',
    group: 'Overview',
    inquiryPermission: true,
  },
  {
    // Customers are shown to administrators and to staff who manage
    // inquiries (the same rule as the database's); the page asks the
    // server whether Customers is switched on.
    label: 'Customer Management',
    icon: 'users',
    to: '/admin/customers',
    group: 'Business',
    inquiryPermission: true,
  },
  {
    label: 'Project Management',
    icon: 'project',
    // Shown to every signed-in user: every active staff member may view
    // projects; the page asks the server who may create and edit.
    to: '/admin/projects',
    group: 'Business',
  },
  {
    // W1: shown to every signed-in user; the page itself checks website
    // access with the server and explains when the user has none.
    label: 'Website Management',
    icon: 'globe',
    to: '/admin/website',
    group: 'Administration',
  },
  {
    // Team (the former Staff Management), Activity and System. Old links
    // to /admin/staff open the Team tab.
    label: 'Settings',
    icon: 'settings',
    to: '/admin/settings',
    group: 'Administration',
    adminOnly: true,
  },
]

export function getDashboardNavigation(
  role,
  currentPath = '/admin',
  canManageInquiries = false,
) {
  return navigationItems
    .filter((item) =>
      (!item.adminOnly || role === 'admin') &&
      (
        !item.inquiryPermission ||
        role === 'admin' ||
        (role === 'staff' && canManageInquiries === true)
      )
    )
    .map((item) => ({
      ...item,
      planned: item.planned === true,
      active: item.to === currentPath ||
        ['/admin/inquiries', '/admin/customers', '/admin/projects', '/admin/settings'].includes(item.to) &&
        currentPath.startsWith(`${item.to}/`) ||
        item.to === '/admin/settings' && currentPath === '/admin/staff',
    }))
}

export function getDashboardNavigationGroups(
  role,
  currentPath = '/admin',
  canManageInquiries = false,
) {
  const items = getDashboardNavigation(role, currentPath, canManageInquiries)
  return navigationGroups
    .map((group) => ({
      label: group,
      items: items.filter((item) => item.group === group),
    }))
    .filter((group) => group.items.length > 0)
}

// The pages that wear the dark look of the public website: the Dashboard,
// Inquiries, Projects and Customers. Every other admin page (Website
// Management, Settings, the planned-module pages) keeps its own look; only
// the shared sidebar is the same everywhere.
const darkSections = ['/admin/inquiries', '/admin/projects', '/admin/customers']

export function usesDarkLook(pathname) {
  const path = String(pathname ?? '').replace(/\/+$/, '') || '/'
  if (path === '/admin') return true
  return darkSections.some((section) => path === section || path.startsWith(`${section}/`))
}
