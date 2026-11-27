// Placeholder content for modules that are planned but not built yet.
// Wording follows PROJECT_ROADMAP.md; details still need confirmation.
import { sitePhotos } from '../data/sitePhotos.js'

export const plannedModules = {
  customers: {
    path: '/admin/customers',
    icon: 'users',
    phase: 6,
    title: 'Customer Management',
    heading: 'Customers',
    summary:
      'Intended to keep customer context in one place across multiple inquiries and projects, so staff can understand a customer’s history without keeping duplicate records.',
    purpose: [
      'A customer record linked to that customer’s inquiries and projects',
      'Relationship history, so staff can see past conversations and work',
      'No disconnected duplicate customer records',
    ],
    questions: [
      'Which customer details to keep',
      'The customer lifecycle',
      'How duplicate customers are merged',
      'The staff workflow',
    ],
    today: {
      text: 'Customer name, email, phone and inquiry category are shown on each inquiry in Inquiry Management.',
      link: { to: '/admin/inquiries', label: 'Open Inquiry Management', requires: 'inquiries' },
    },
    photo: sitePhotos.livingStone,
    sketch: 'list-detail',
  },
  projects: {
    path: '/admin/projects',
    icon: 'project',
    phase: 7,
    title: 'Project Management',
    heading: 'Projects',
    summary:
      'Intended to coordinate the delivery work that results from customer engagements, using one shared project record that will also support the public portfolio.',
    purpose: [
      'A shared project record for each job',
      'Project status and the operational details Braunwork confirms it needs',
      'The same record supports publishing approved projects on the website',
    ],
    questions: [
      'The project lifecycle and status steps',
      'Milestones and ownership',
      'Whether scheduling or costing is needed (not assumed)',
      'Which project details may become public',
    ],
    today: {
      text: 'Projects are not tracked in the system yet. The public portfolio shows “Portfolio coming soon”.',
      link: { href: '/#projects', label: 'View the public portfolio' },
    },
    photo: sitePhotos.constructionSite,
    sketch: 'cards',
  },
  website: {
    path: '/admin/website',
    icon: 'globe',
    phase: 8,
    title: 'Website Management',
    heading: 'Website content',
    summary:
      'Intended to maintain approved public content, especially project descriptions and photos, and to control what appears on the website, without a second copy of project data.',
    purpose: [
      'Publish and update approved project content from the shared project records',
      'Keep unapproved or placeholder material out of the public portfolio',
      'Simple forms, not a page builder',
    ],
    questions: [
      'Who may publish content',
      'The approval flow before content goes live',
      'Which website content is editable',
    ],
    today: {
      text: 'Website text and sections are updated in the code by the development team.',
      link: { href: '/', label: 'View the public website' },
    },
    photo: sitePhotos.kitchenBright,
    sketch: 'editor',
  },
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
