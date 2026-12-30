// Built-in text of the public page sections (Home, About, Services,
// Materials, Process, Reviews) and the built-in state of the photo spots
// (every spot shows its built-in photo): the content the site shipped with. It is
// shown until published content arrives from Website Management, and
// whenever that content is missing or not valid. The W2 database seed was
// generated from this file as it was on 2026-12-13 (frozen copy:
// tools/website-sql/w2-inputs.json). Fields added later (the `optional`
// ones of shared/websiteContentSpec.js) are not in stored content until
// someone saves them; until then the website shows their values from here.

import {
  websiteGroupPhotos, websiteGroupPhotosField, websiteMorePhotos, websiteMorePhotosField, websiteOtherServiceMoreField,
  websiteOtherServiceSpots,
} from '../../shared/websiteContentSpec.js'

function emptySpots(count) {
  return Array.from({ length: count }, () => ({ image: '', alt: '', focus: 'center' }))
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

export const builtInPageContent = deepFreeze({
  home: {
    hero_script: 'Since 2019',
    hero_kicker: 'Braunwork Builders Corporation',
    hero_title: 'Built on experience.',
    hero_title_accent: 'Driven by craft.',
    hero_lead:
      'Braunwork Builders Corporation creates residential construction, modular cabinetry, and interior fit-out solutions rooted in craftsmanship, practical thinking, and dependable execution.',
    cta_primary: 'Request a Consultation',
    cta_secondary: 'View Projects',
    hero_facts: ['Dasmariñas City, Cavite', 'Est. 2019', 'Construction · Cabinetry · Fit-out'],
    hero_side: 'Kitchen · Closet · Vanity',
    slides: [
      { caption: 'Residential construction' },
      { caption: 'Modular kitchen' },
      { caption: 'Closet' },
      { caption: 'Vanity' },
    ],
    cards: [
      {
        label: '01 — Kitchen',
        title: 'Modular Kitchen',
        description: 'Custom-designed kitchen cabinets and storage solutions made to fit your space.',
      },
      {
        label: '02 — Closet',
        title: 'Closet',
        description: 'Functional and customized closet systems designed for organized living.',
      },
      {
        label: '03 — Vanity',
        title: 'Vanity',
        description: 'Custom vanity cabinets that combine practical storage and clean design.',
      },
    ],
    // No highlight chosen: the first screen shows the newest published
    // projects, then the service tiles (W5, 2026-12-24).
    highlights: [],
  },
  about: {
    label: '01 — About / Our story',
    heading: 'Adapt, improve, and',
    heading_accent: 'build better.',
    motto: 'Built on Experience. Driven by Systems. Focused on Quality.',
    intro: [
      'From the start, Braunwork has approached every project with a practical understanding of how spaces need to function in real life.',
      'That same philosophy guides the company today as it continues to deliver thoughtful construction, cabinetry, and interior improvements with consistency and care.',
    ],
    story: [
      {
        marker: '2019',
        title: 'Our Story',
        description:
          'Founded by Harley Julian on July 12, 2019, Braunwork began as a construction company, building its foundation through hands-on experience, craftsmanship, and a commitment to quality.',
      },
      {
        marker: 'Growth',
        title: 'Expanding Our Capabilities',
        description:
          'As the industry evolved during the pandemic, the company expanded into modular cabinetry and built-in solutions. Over the years, it refined its production systems, fabrication processes, and quality standards.',
      },
      {
        marker: 'Today',
        title: 'Building the Next Chapter',
        description:
          'With experience in design, fabrication, and construction, Braunwork now offers modular cabinetry, interior fit-outs, renovations, and complete residential construction.',
      },
    ],
    badge_label: 'Founded',
    badge_value: '2019',
    badge_text: 'Dasmariñas City, Cavite',
    vision_label: 'Where we want to go',
    vision_title: 'Our Vision',
    vision_text:
      'To be a trusted name in construction and interior solutions, recognized for quality workmanship, thoughtful design, and reliable project delivery.',
    mission_label: 'What guides our work',
    mission_title: 'Our Mission',
    mission_text:
      'To provide practical and well-crafted construction and interior solutions through skilled workmanship, organized processes, and a commitment to customer satisfaction.',
    values: [
      { title: 'Quality', description: 'We aim to deliver work that reflects care, consistency, and attention to detail.' },
      { title: 'Integrity', description: 'We value honesty, accountability, and doing what is right in every project.' },
      { title: 'Craftsmanship', description: 'We take pride in the skill, effort, and precision behind the work we do.' },
      {
        title: 'Continuous Improvement',
        description: 'We keep learning, refining our processes, and finding better ways to work.',
      },
    ],
    team_label: 'The people behind the work',
    team_title: 'Meet the Team',
    team_text:
      'Every project is made possible by the people who bring experience, skill, and dedication to the work.',
    // The company's core values as supplied by the owner on 2026-12-15, each
    // with its text for the internal team and for external stakeholders.
    core_values_label: 'Core values',
    core_values_title: 'C.A.R.E. as our CORE',
    core_values: [
      {
        title: 'Craftsmanship',
        internal:
          'We hold ourselves to the highest standard of precision and pride in every cut, installation, and construction phase as we believe that treating our work is an art form.',
        external:
          'We deliver flawless, world-class execution that exceeds the exacting expectations of our clients and elevates every property.',
      },
      {
        title: 'Accountability',
        internal:
          'We take complete ownership of our roles, respect our commitments to one another, and maintain total integrity on every site.',
        external:
          'We honor our promises with absolute reliability, transparent updates, and unwavering trustworthiness on every high-profile project.',
      },
      {
        title: 'Reliability',
        internal:
          'We support and trust one another, creating a reassuring, stable workplace where everyone feels secure and empowered to grow.',
        external:
          'We provide complete peace of mind through absolute discretion, dependable timelines, and a completely stress-free client journey.',
      },
      {
        title: 'Excellence',
        internal:
          'We uphold professionalism, grace under pressure, and respectful working culture while continuously mastering our craft, maintaining high standards, and taking pride in our collective work.',
        external:
          'We deliver world-class execution and uncompromising quality that matches the prestige of our high-profile clients and properties.',
      },
    ],
    // No team event on the team's page (W8, 2026-12-30).
    team_event_title: '',
    team_event_text: '',
  },
  services: {
    label: '02 — Services & Solutions',
    heading: 'Thoughtful solutions',
    heading_accent: 'for every space.',
    intro:
      'From custom cabinetry and carefully selected materials to interior design and renovation, Braunwork provides practical solutions built around your space and needs.',
    link_label: 'Request a consultation',
    products: [
      {
        title: 'Modular Kitchen',
        description: 'Custom-designed kitchen cabinets and storage solutions made to fit your space.',
      },
      { title: 'Closet', description: 'Functional and customized closet systems designed for organized living.' },
      { title: 'Vanity', description: 'Custom vanity cabinets that combine practical storage and clean design.' },
      {
        title: 'Entertainment Cabinet',
        description: 'Built-in entertainment units designed to complement your interior.',
      },
      {
        title: 'Countertops',
        description: 'Countertop solutions available in solid surface and quartz materials.',
      },
      {
        title: 'Official / Store Installations',
        description: 'Installation solutions for official stores and commercial spaces.',
      },
    ],
    other_label: 'Other services',
    other_services: ['Interior Design', 'Renovation', 'Interior Fit-out', '2D & 3D Design Layout and Visualization'],
    cta_label: 'Have a project in mind?',
    cta_title: 'Let\'s discuss your space.',
    cta_button: 'Get in Touch',
    // No description of a further service (W6, 2026-12-25), by place.
    other_descriptions: Array.from({ length: websiteOtherServiceSpots }, () => ''),
  },
  materials: {
    label: '03 — Materials & Specifications',
    heading: 'What goes into',
    heading_accent: 'our work.',
    intro: 'Explore the materials, finishes, and hardware options used in our cabinetry and interior solutions.',
    categories: [
      {
        title: 'System Door Fronts',
        items: [
          'Melamine-faced marine plywood laminate',
          'Glass doors',
          'Lacquered doors (automotive paint)',
          'Aluminum-framed glass doors',
          'Solid wood doors',
        ],
      },
      {
        title: 'Cabinet Carcass',
        items: ['Melamine marine plywood', 'High-moisture-resistant material for kitchen durability'],
      },
      { title: 'Countertop Materials', items: ['Solid surface', 'Quartz'] },
      {
        title: 'Hardware & Accessories',
        items: ['Blum German-brand hinges and drawer systems', 'Wall fixing units', 'Plinth'],
      },
    ],
    swatches: [
      { name: 'Solid wood doors', note: 'Door fronts' },
      { name: 'Lacquered doors', note: 'Automotive paint finish' },
      { name: 'Glass doors', note: 'Door fronts' },
      { name: 'Melamine laminate', note: 'Marine plywood' },
      { name: 'Quartz', note: 'Countertops' },
      { name: 'Solid surface', note: 'Countertops' },
    ],
  },
  process: {
    label: '04 — Our process',
    heading: 'A clear, practical path',
    heading_accent: 'from concept to completion.',
    intro:
      'Every project starts with understanding your needs and ends with delivering a space built with care and purpose.',
    steps: [
      {
        title: 'Consultation',
        description:
          'We discuss your ideas, requirements, preferred style, budget, and project goals to understand what you need.',
      },
      {
        title: 'Planning & Design',
        description:
          'We develop the project approach, discuss materials and specifications, and prepare the necessary designs and plans.',
      },
      {
        title: 'Execution',
        description:
          'Our team carries out the agreed construction, fabrication, or installation work with attention to detail and quality.',
      },
      {
        title: 'Completion & Turnover',
        description: 'We complete the project, review the finished work, and prepare the space for handover.',
      },
    ],
  },
  reviews: {
    label: '06 — Reviews / Client feedback',
    heading: 'What clients say',
    heading_accent: 'about Braunwork.',
    intro:
      'The experiences and feedback shared by clients reflect the care and attention that go into every project.',
    reviews: [
      {
        author: 'Janice Bartolome',
        quote:
          'I saw your work, ang ganda at polido! I will certainly refer to brownworks to my friends! I am so happy and thank you again!',
        hidden: false,
      },
      {
        author: 'Patricia Mae Tamayo',
        quote:
          'I\'m so happy with the FEEL, MOOD, and TONE of my condo. I love my kitchen, dresser, TV console, closet, shoe rack, bed, and bathroom storage — everything I wanted was achieved!\n\nIt\'s the little details that made my heart smile. Thank you for making my new home feel so special and for turning what I envisioned into reality. We are forever grateful that you were the contractor for this project!',
        hidden: false,
      },
      { author: 'Van Damme', quote: 'Sooo good!✨', hidden: false },
      {
        author: 'Il_lusso',
        quote:
          'Seeing all the details finally come together makes me appreciate the work of braunwork even more. Grabe, sobrang pulido! Every little request - from the vault, lighting, storage, down to the colors - was thoughtfully executed. They really paid attention to every detail and brought my vision to life. I can\'t wait to show you the finished space.',
        hidden: false,
      },
    ],
    mentions_label: 'Notable mentions',
    mentions: [
      { author: 'Joycepring', quote: '😍🙌', hidden: false },
      {
        author: 'Alex Gonzaga',
        quote:
          'Sobrang good din sila, sobrang bait ng owner and then sobra din yung after service nila, pag meron kang problema nagpapapunta kaagad sila ng mga staff, thank you so much brownwork for giving me the best deal and discount',
        hidden: false,
      },
    ],
  },
  // No uploaded photo anywhere: each spot shows the photo the layout ships
  // with (src/data/sitePhotoSpots.js).
  photos: {
    home_slides: emptySpots(4),
    home_cards: emptySpots(3),
    about: emptySpots(4),
    services: emptySpots(6),
    materials: emptySpots(6),
    process: emptySpots(1),
    reviews: emptySpots(1),
    contact: emptySpots(1),
    // No uploaded video: the Home hero shows the four large photos.
    home_video: [{ video: '', alt: '', caption: '' }],
    // No further pictures of a service or a material, and no photo of a
    // further service: each of those shows a sample that fits its name.
    ...Object.fromEntries(Object.entries(websiteMorePhotos).flatMap(([section, { tiles }]) => Array.from(
      { length: tiles },
      (_, index) => [websiteMorePhotosField(section, index), []],
    ))),
    services_other: emptySpots(websiteOtherServiceSpots),
    // No video behind Process (its photo shows) and no further team
    // pictures (W5, 2026-12-24).
    process_video: [{ video: '', alt: '', caption: '' }],
    about_team_more: [],
    // No pictures of a material group and no further pictures of a further
    // service (W6, 2026-12-25).
    ...Object.fromEntries(Array.from({ length: websiteGroupPhotos.groups }, (_, index) => [websiteGroupPhotosField(index), []])),
    ...Object.fromEntries(Array.from({ length: websiteOtherServiceSpots }, (_, index) => [websiteOtherServiceMoreField(index), []])),
    // No video reviews (W7, 2026-12-28): the Reviews row shows the written
    // reviews only.
    reviews_videos: [],
    // No team event pictures and no year in review (W8, 2026-12-30).
    about_team_event: [],
    year_recaps: [],
  },
})
