/* Demo-mode stand-in for the Instagram posts route: made-up captions on generated pictures, in two pages
   so the infinite scroll can be seen. Nothing here is a real post. */

import type { InstagramPage, InstagramPost } from "./api";

/** A small square picture from brand colours, as an inline SVG so no files are needed. */
function art(bg: string, ring: string, dot: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" fill="${bg}"/>` +
    `<circle cx="300" cy="300" r="230" fill="none" stroke="${ring}" stroke-width="46"/>` +
    `<circle cx="300" cy="300" r="140" fill="none" stroke="${dot}" stroke-width="30" stroke-dasharray="26 22"/>` +
    `<circle cx="300" cy="300" r="52" fill="${ring}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const POSTS: InstagramPost[] = [
  ["Notice one thing today that you would normally rush past. What did slowing down show you?", "#f8e3c4", "#d49537", "#b9536a"],
  ["A takeaway from this week's prompt: gratitude is easier to find when you look for the small things.", "#dcebf6", "#539bcf", "#be678c"],
  ["Practice note: three slow breaths before answering a prompt changes what comes out.", "#f7dde3", "#b9536a", "#6f9aa0"],
  ["What would you tell yourself a year ago? Keep it to one sentence.", "#e3efe9", "#6f9aa0", "#d49537"],
  ["Prompt takeaway: you do not have to finish a thought for it to be worth writing down.", "#ece7f3", "#7a7fb7", "#d49537"],
  ["Practice note: reread an old answer. Notice what has quietly changed.", "#fbe6d3", "#c45a5a", "#539bcf"],
].map(([caption, bg, ring, dot], i) => ({
  id: `demo-${i + 1}`,
  permalink: "https://www.instagram.com/petalprogress.grow/",
  caption,
  postedAt: new Date(Date.now() - (i * 6 + 2) * 86_400_000).toISOString(),
  media: [{ type: "image" as const, url: art(bg, ring, dot) }],
}));

const PAGE = 3;

export function demoInstagram(cursor: string | null): InstagramPage {
  const start = cursor ? Number(cursor) : 0;
  const end = Math.min(start + PAGE, POSTS.length);
  return { posts: POSTS.slice(start, end), next: end < POSTS.length ? String(end) : null };
}
