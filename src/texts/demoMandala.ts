/* Demo-mode stand-in for the texts service's /mandala reply: made-up prompts and
   answers laid onto the real 147-tile layout, in the order the renderer lights them
   for seed 42, with a real rendered image. Only the words are made up. */

import { DEMO_TILE_ORDER } from "./demoTileOrder";
import type { MandalaTile, MandalaView, PromptCategory, Subscription } from "./api";

const CATEGORY: PromptCategory[] = ["inward", "outward", "growth"];

/** The demo's image is rendered for exactly this many prompts (public/demo/mandala-23.png). */
const DEMO_DONE = 23;

const SAMPLES: [string, string][] = [
  ["What is one small thing that made today easier?", "The quiet twenty minutes with coffee before anyone else was up."],
  ["Who would you like to thank, and for what?", "My sister, for sitting on the phone with me while I sorted out the move."],
  ["What is something you are learning to let go of?", "Needing every day to be productive to feel okay about it."],
  ["Describe a place where you feel most like yourself.", "The back steps at my grandmother's, bare feet, listening to the neighbourhood."],
  ["What did you do this week that you are proud of?", "I said no to something without over-explaining."],
  ["What does rest look like for you right now?", "A walk with no podcast, and going to bed before ten."],
];

export function demoMandala(sub: Subscription | null): MandalaView {
  const tiles: MandalaTile[] = [];
  for (let k = 1; k <= DEMO_DONE; k++) {
    const [prompt, answer] = SAMPLES[(k - 1) % SAMPLES.length];
    const daysAgo = (DEMO_DONE - k) * 2;
    tiles.push({
      tileId: DEMO_TILE_ORDER[k - 1],
      promptIndex: k,
      category: CATEGORY[(k - 1) % 3],
      prompt,
      answer,
      answeredAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    });
  }
  return {
    displayName: sub?.displayName ?? "gentle_heron_42",
    promptsDone: DEMO_DONE,
    imageUrl: "/demo/mandala-23.png",
    tiles,
  };
}
