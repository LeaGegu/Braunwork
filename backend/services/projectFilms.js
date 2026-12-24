import { createWebsiteVideoStore } from './websiteVideos.js';

// Project films: one short film per project, shown on the project's public
// page as a "Watch the film" tile that plays only when a visitor asks for
// it, without sound (backend/sql/p5_project_films.sql lists the films of a
// project in public.project_videos; the website draft names one in
// `video`).
//
// Every upload is cleaned exactly like the Home video
// (services/websiteVideos.js: encoded again with ffmpeg, no sound, no
// location or camera details, a still picture of the first moment), with
// limits of its own: up to two minutes, and an upright film keeps within
// 1600 pixels of height as well. The files live in a PRIVATE bucket of
// their own; a visitor gets a film only while a published project names it
// (routes/portfolioPublic.js), and staff through the signed-in project
// routes (routes/projects.js).

export const PROJECT_FILM_BUCKET = 'project-videos';
export const PROJECT_FILM_MAX_SECONDS = 120;
export const PROJECT_FILM_MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const PROJECT_FILM_MAX_STORED_BYTES = 40 * 1024 * 1024;
export const PROJECT_FILM_MAX_HEIGHT = 1600;
// A practical limit (checked by the backend before an upload is cleaned).
export const PROJECT_FILMS_PER_PROJECT = 10;

export const projectFilmLimits = Object.freeze({
  maxSeconds: PROJECT_FILM_MAX_SECONDS,
  maxUploadBytes: PROJECT_FILM_MAX_UPLOAD_BYTES,
  maxStoredBytes: PROJECT_FILM_MAX_STORED_BYTES,
  maxHeight: PROJECT_FILM_MAX_HEIGHT,
  encodeTimeoutMs: 8 * 60 * 1000,
});

export function createProjectFilmStore({ storageClient, ...options } = {}) {
  return createWebsiteVideoStore({
    storageClient,
    bucket: PROJECT_FILM_BUCKET,
    cacheBytes: 96 * 1024 * 1024,
    limits: projectFilmLimits,
    ...options,
  });
}
