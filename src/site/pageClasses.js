// The classes the page styles hang on (src/styles/site.css):
//   bw-site  every public page
//   js       parts may wait to come in (only where the page really runs)
//   mo24     the page may move
//   s1 q1 w1 the home page · ab w1 the About page · work a project page
//   dt       a page of its own: a service, a material group, the team
export const pageClasses = {
  home: 's1 q1 w1',
  about: 'ab w1',
  project: 'work',
  detail: 'dt',
}

// For a place that only draws the public sections as a picture (the admin
// Website page and the project preview): no waiting, no motion.
export const pictureClass = (page = 'home') => `bw-site ${pageClasses[page] ?? pageClasses.home}`
