// Placeholder content for modules that are planned but not built yet.
// Wording follows PROJECT_ROADMAP.md; details still need confirmation.
import { sitePhotos } from '../data/sitePhotos.js'

export const plannedModules = {
  settings: {
    path: '/admin/settings',
    icon: 'settings',
    phase: 10,
    title: 'Settings',
    heading: 'Settings',
    heroTitle: 'Settings & audit log',
    summary:
      'Intended for controlled administration and accountability as the platform grows: agreed system settings, and a protected history of important changes.',
    purpose: [
      'Administrators manage agreed system settings safely',
      'An audit history of important administrative and business changes',
      'Audit records visible only to the right people',
    ],
    questions: [
      'Which settings are needed',
      'Which actions are recorded',
      'Who can see audit records',
      'How long records are kept',
    ],
    today: {
      text: 'Staff accounts and permissions are managed in Staff Management. The Gmail connection is managed from an inquiry’s page.',
      link: { to: '/admin/staff', label: 'Open Staff Management', requires: 'admin' },
    },
    photo: sitePhotos.nightHouse,
    sketch: 'settings',
  },
}
