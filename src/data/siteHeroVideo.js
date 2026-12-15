// A video built into the code for the Home hero, used only while no
// uploaded video is published. It is `null`: the Home video is uploaded in
// Website Management (Home → "Photos & video"), where the backend cleans it
// and keeps it in private storage, and the four large Home photos are the
// fallback.
//
// On 2026-12-15 a clip cut from the company's kickoff-day video sat here
// for a few hours, until the same clip was uploaded and published through
// the page. Nothing of it is in the repository (it shows staff and workers
// recognisably). To build such a loop from a source video again:
// tools/hero-video/build-loop.mjs (needs ffmpeg).
//
// To build a clip in again, import its files and export
// { src, poster, caption, label } here; keep the texts to what it shows.
export const siteHeroVideo = null
