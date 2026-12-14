/* ══════════════════════════════════════════════════════
   Everything the texts flow asks of the outside world.

   Live mode:
     - Sign-up sends NO text before payment. Stripe Checkout runs first; then
       the welcome page asks for the number and consent and "claims" the paid
       session, which creates the account and subscriber row and sends the one
       "Reply YES" text. Nothing is texted to a number nobody has paid for.
     - Sign-in is Supabase phone auth (Twilio as the SMS provider), and only
       numbers that already have an account get a code.
     - Reading your subscription is a direct Supabase read (RLS: own row only).
     - Anything that WRITES subscriber state goes through petalprogress-sms at
       VITE_TEXTS_API_URL, because sms_subscribers has no user write policy.

   Demo mode (VITE_TEXTS_DEMO=true):
     - No network. "Payment" goes straight to the confirmation page, and any
       6-digit code signs you in. For clicking through the flow before the backend
       exists. Supabase is never loaded, so no keys are needed.
   ══════════════════════════════════════════════════════ */

import { CONSENT_VERSION, consentText, type SendWindowId } from "./config";
import { clearDraft, loadDraft, newDraft, type SignupDraft } from "./draft";
import { hoursForWindows, windowForHour } from "./schedule";

export const DEMO = import.meta.env.VITE_TEXTS_DEMO === "true";
/**
 * Dev only (`VITE_TEXTS_PREVIEW=true npm run dev`): the mandala page shows a real subscriber's progress, with
 * sample answers, from files made by petalprogress-sms scripts/preview_random_mandala.py. No sign-in, no
 * network. `import.meta.env.DEV` is false in a production build, so this is removed from what ships.
 */
export const PREVIEW = import.meta.env.DEV && import.meta.env.VITE_TEXTS_PREVIEW === "true";
const API_URL = (import.meta.env.VITE_TEXTS_API_URL ?? "").replace(/\/$/, "");

export type SubscriptionStatus =
  | "awaiting_confirmation" // paid, hasn't replied YES yet
  | "active"
  | "paused"
  | "past_due" // Stripe couldn't take the latest payment
  | "cancelled";

export interface Subscription {
  phone: string;
  /** Signature on the mandala images, e.g. "Gentle_Heron_42". Fixed at sign-up. Null for rows made before it existed. */
  displayName: string | null;
  perWeek: number;
  sendWindows: SendWindowId[];
  timezone: string;
  status: SubscriptionStatus;
  /** Prompts completed so far (current_prompt_index). */
  promptsDone: number;
}

export interface Preferences {
  perWeek: number;
  sendWindows: SendWindowId[];
  timezone: string;
}

/** Where a paid Checkout Session stands: has a number been attached yet? */
export interface ClaimStatus {
  claimed: boolean;
  phone: string | null;
  displayName: string | null;
}

/** Loaded on first use so demo mode never needs Supabase keys. */
async function db() {
  return (await import("../lib/supabase")).supabase;
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await (await db()).auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  return { Authorization: `Bearer ${token}` };
}

/** `auth: false` for the calls made before an account exists: checkout and claim. */
async function callApi<T>(path: string, body: unknown, { auth = true } = {}): Promise<T> {
  if (!API_URL) throw new Error("Texts service isn't configured (VITE_TEXTS_API_URL).");
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(auth ? await authHeader() : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    // The texts service answers errors as {"error": "..."}, written for people.
    const payload = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || `Something went wrong (${res.status}). Please try again.`);
  }
  return res.json() as Promise<T>;
}

/* ── Demo state ── */

const DEMO_KEY = "pp-texts-demo-subscription";

function demoRead(): Subscription | null {
  try {
    const raw = sessionStorage.getItem(DEMO_KEY);
    return raw ? (JSON.parse(raw) as Subscription) : null;
  } catch {
    return null;
  }
}

function demoWrite(sub: Subscription | null) {
  try {
    if (sub) sessionStorage.setItem(DEMO_KEY, JSON.stringify(sub));
    else sessionStorage.removeItem(DEMO_KEY);
  } catch {
    /* ignore */
  }
}

let demoPhone: string | null = null;

/** Demo banner's "Reset": forget the fake subscription and sign-up choices. */
export function resetDemo() {
  demoPhone = null;
  demoWrite(null);
  clearDraft();
}

/* ── Auth: text-code login ── */

/**
 * Text a 6-digit sign-in code. Never creates an account: accounts are made by
 * the texts service after payment, so a code only ever goes to a subscriber.
 */
export async function sendCode(phone: string) {
  if (DEMO) {
    demoPhone = phone;
    return;
  }
  const { error } = await (await db()).auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: false },
  });
  if (error) throw new Error(friendlyAuthError(error.message));
}

export async function verifyCode(phone: string, code: string) {
  if (DEMO) {
    if (!/^\d{6}$/.test(code)) throw new Error("That code didn't match. Check the text and try again.");
    demoPhone = phone;
    // Signing in as a returning subscriber: give the demo someone to be, so settings has something to show.
    if (!demoRead()) {
      demoWrite({
        phone,
        displayName: "gentle_heron_42",
        perWeek: 3,
        sendWindows: ["morning"],
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago",
        status: "active",
        promptsDone: 23,
      });
    }
    return;
  }
  const { error } = await (await db()).auth.verifyOtp({ phone, token: code, type: "sms" });
  if (error) throw new Error(friendlyAuthError(error.message));
}

export async function isSignedIn(): Promise<boolean> {
  if (PREVIEW) return true;
  if (DEMO) return demoPhone !== null || demoRead() !== null;
  const { data } = await (await db()).auth.getSession();
  return data.session !== null;
}

export async function signOut() {
  if (DEMO) {
    demoPhone = null;
    demoWrite(null);
    return;
  }
  await (await db()).auth.signOut();
}

function friendlyAuthError(message: string): string {
  if (/expired|invalid/i.test(message)) return "That code didn't match or has expired. Try again, or send a new one.";
  if (/not found|signups not allowed/i.test(message))
    return "We couldn't find texts for that number. Did you mean to sign up?";
  if (/rate|too many/i.test(message)) return "Too many tries. Please wait a minute and try again.";
  if (/already|exists|registered/i.test(message)) return "That number already has an account.";
  return message;
}

/**
 * Paid but never entered a number? They can't sign in (no phone on file), so
 * the sign-in page offers this: the texts service looks up paid, unclaimed
 * Checkout Sessions by the email Stripe collected and emails the finish link
 * (/guided-journal/welcome?session_id=…). Unauthenticated; sends email, not
 * texts. The service must answer the same way whether or not it found
 * anything, so this can't be used to check who has paid.
 */
export async function resendClaimLink(email: string) {
  if (DEMO) return;
  await callApi("/resend-claim-link", { email }, { auth: false });
}

/* ── Change number (settings) ── */

/**
 * Text a code to the NEW number, using Supabase's phone-change flow: the
 * account's phone only switches once the code is verified, and Supabase's
 * rate limits apply. Only a signed-in subscriber can call this, so the
 * exposure is the same as sign-in.
 */
export async function startPhoneChange(newPhone: string) {
  if (DEMO) return;
  const { error } = await (await db()).auth.updateUser({ phone: newPhone });
  if (error) throw new Error(friendlyAuthError(error.message));
}

/**
 * Verify the code from the new number (which switches the account's phone),
 * then tell the texts service. It copies the account's new phone onto the
 * subscriber row, stores the fresh consent record, and sends one courtesy
 * text to the old number saying prompts have moved.
 */
export async function confirmPhoneChange(newPhone: string, code: string) {
  if (DEMO) {
    if (!/^\d{6}$/.test(code)) throw new Error("That code didn't match. Check the text and try again.");
    const sub = demoRead();
    if (sub) demoWrite({ ...sub, phone: newPhone });
    demoPhone = newPhone;
    return;
  }
  const { error } = await (await db()).auth.verifyOtp({ phone: newPhone, token: code, type: "phone_change" });
  if (error) throw new Error(friendlyAuthError(error.message));
  await callApi("/phone-changed", { consent_version: CONSENT_VERSION, consent_text: consentText() });
}

/* ── Subscription ── */

/** Your subscription, or null if you haven't finished signing up. */
export async function getSubscription(): Promise<Subscription | null> {
  if (DEMO) return demoRead();

  const { data: row, error } = await (await db())
    .from("sms_subscribers")
    .select(
      "phone, display_name, texts_per_week, send_hour, timezone, subscription_status, consent_confirmed_at, sms_opted_out_at, current_prompt_index",
    )
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return null;

  // subscription_status holds billing state and pause ('paused'); the YES is
  // its own column (consent_confirmed_at).
  let status: SubscriptionStatus;
  if (row.subscription_status === "cancelled" || row.sms_opted_out_at) status = "cancelled";
  else if (row.subscription_status === "past_due") status = "past_due";
  else if (!row.consent_confirmed_at) status = "awaiting_confirmation";
  else if (row.subscription_status === "paused") status = "paused";
  else status = "active";

  return {
    phone: row.phone,
    displayName: row.display_name ?? null,
    perWeek: row.texts_per_week,
    // One column, one hour, so only one window comes back until the schema holds a list.
    sendWindows: [windowForHour(row.send_hour)],
    timezone: row.timezone,
    status,
    // current_prompt_index is the prompt they're ON (1-based), so finished = one less.
    promptsDone: Math.max(0, row.current_prompt_index - 1),
  };
}

/**
 * Start Stripe Checkout. No account exists yet, so this call is unauthenticated.
 * The texts service creates the Checkout Session with these choices as
 * metadata. success_url carries the Checkout Session id, which the welcome
 * page then uses to claim the paid session with a phone number.
 */
export async function startCheckout(draft: SignupDraft) {
  if (DEMO) {
    // Stripe's hosted page can't be mocked up; say so, then land where it would send you.
    window.alert(
      "Demo mode: this is where Stripe's secure checkout page would open, on stripe.com. " +
        "After paying you'd be sent straight back here to pick a signature and enter your number.",
    );
    window.location.assign("/guided-journal/welcome?session_id=demo");
    return;
  }

  const { url } = await callApi<{ url: string }>(
    "/checkout",
    {
      texts_per_week: draft.perWeek,
      send_hours: hoursForWindows(draft.sendWindows),
      timezone: draft.timezone,
      source: draft.source,
      success_url: `${window.location.origin}/guided-journal/welcome?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${window.location.origin}/guided-journal?step=review`,
    },
    { auth: false },
  );
  window.location.assign(url);
}

/**
 * After payment: attach a phone number, signature and consent to the paid
 * Checkout Session. The session id (from success_url) is the proof of payment,
 * since there's no account to sign in to yet. The texts service verifies the
 * session is paid, creates the account and subscriber row from the session's
 * metadata, stores the consent, and sends "Reply YES" to the number. Calling
 * it again for the same session before the YES arrives changes the number
 * and resends, so a typo is fixed by just entering the number again.
 */
export async function claimCheckout(
  sessionId: string | null,
  phone: string,
  displayName: string,
): Promise<{ displayName: string }> {
  if (DEMO) {
    const d = loadDraft() ?? newDraft();
    demoWrite({
      phone,
      displayName,
      perWeek: d.perWeek,
      sendWindows: d.sendWindows,
      timezone: d.timezone,
      status: "awaiting_confirmation",
      promptsDone: 0,
    });
    demoPhone = phone;
    return { displayName };
  }
  if (!sessionId) throw new Error("This link is missing its payment reference. Please use the link from your receipt.");
  // Signatures are unique. If the one picked here is already taken, the
  // service changes the number and tells us what it stored; show that one.
  const r = await callApi<{ display_name?: string }>(
    "/claim",
    {
      session_id: sessionId,
      phone,
      display_name: displayName,
      consent_version: CONSENT_VERSION,
      consent_text: consentText(),
    },
    { auth: false },
  );
  return { displayName: r.display_name || displayName };
}

export async function updatePreferences(prefs: Preferences) {
  if (DEMO) {
    const sub = demoRead();
    if (sub) demoWrite({ ...sub, ...prefs });
    return;
  }
  await callApi("/preferences", {
    texts_per_week: prefs.perWeek,
    send_hours: hoursForWindows(prefs.sendWindows),
    timezone: prefs.timezone,
  });
}

/**
 * Has this paid session already been claimed with a number? Lets the welcome
 * page skip straight to "check your phone" on a reload, instead of asking
 * for the name and number again. Unauthenticated, keyed on the session id.
 */
export async function getClaimStatus(sessionId: string): Promise<ClaimStatus> {
  if (DEMO) {
    const sub = sessionId === "demo" ? demoRead() : null;
    return sub
      ? { claimed: true, phone: sub.phone, displayName: sub.displayName }
      : { claimed: false, phone: null, displayName: null };
  }
  const r = await callApi<{ claimed: boolean; phone?: string | null; display_name?: string | null }>(
    "/claim-status",
    { session_id: sessionId },
    { auth: false },
  );
  return { claimed: r.claimed, phone: r.phone ?? null, displayName: r.display_name ?? null };
}

export async function setPaused(paused: boolean) {
  if (DEMO) {
    const sub = demoRead();
    if (sub) demoWrite({ ...sub, status: paused ? "paused" : "active" });
    return;
  }
  await callApi(paused ? "/pause" : "/resume", {});
}

/** Stripe's hosted billing page: card, receipts, cancel. */
export async function openBillingPortal() {
  if (DEMO) {
    window.alert("Demo mode: this would open Stripe's billing page.");
    return;
  }
  const { url } = await callApi<{ url: string }>("/billing-portal", {
    return_url: `${window.location.origin}/guided-journal/account`,
  });
  window.location.assign(url);
}

/* ── Your mandala ── */

export type PromptCategory = "inward" | "outward" | "growth";

/** One revealed tile: the prompt that lit it and what you answered. */
export interface MandalaTile {
  /** Tile id on the 147-tile layout, e.g. "B-07". */
  tileId: string;
  /** 1-based, the order prompts were sent in. */
  promptIndex: number;
  category: PromptCategory;
  prompt: string;
  /** Your reply, or null if the prompt went out but wasn't answered (shouldn't happen for a lit tile). */
  answer: string | null;
  answeredAt: string | null;
}

export interface MandalaView {
  displayName: string | null;
  promptsDone: number;
  /** The real artwork on the lit tiles only (every other tile is flat colour), rendered by the server. Null: draw plain tiles. */
  imageUrl: string | null;
  /** Only the tiles revealed so far; every other tile is still dark. */
  tiles: MandalaTile[];
}

/**
 * The signed-in subscriber's mandala with the prompt and answer behind each lit
 * tile. Prompts and answers are server-side only (no read grant on `prompts` or
 * `messages`), so this goes through the texts service, which works out which tile
 * each prompt lit using the same per-person shuffle the Monday image uses.
 * Expected reply: { display_name, prompts_done, tiles: [{ tile_id, prompt_index,
 * category, prompt, answer, answered_at }] }.
 */
export async function getMandalaView(): Promise<MandalaView> {
  if (PREVIEW) {
    const res = await fetch("/dev-preview/mandala.json");
    if (!res.ok) {
      throw new Error("No preview yet. In petalprogress-sms run: .venv/bin/python scripts/preview_random_mandala.py");
    }
    return res.json() as Promise<MandalaView>;
  }
  if (DEMO) return (await import("./demoMandala")).demoMandala(demoRead());

  const r = await callApi<{
    display_name: string | null;
    prompts_done: number;
    image_url: string | null;
    tiles: {
      tile_id: string;
      prompt_index: number;
      category: PromptCategory;
      prompt: string;
      answer: string | null;
      answered_at: string | null;
    }[];
  }>("/mandala", {});
  return {
    displayName: r.display_name,
    promptsDone: r.prompts_done,
    imageUrl: r.image_url ?? null,
    tiles: r.tiles.map((t) => ({
      tileId: t.tile_id,
      promptIndex: t.prompt_index,
      category: t.category,
      prompt: t.prompt,
      answer: t.answer,
      answeredAt: t.answered_at,
    })),
  };
}

/* ── Animated mandala ── */

export interface MandalaAnimation {
  /** "rendering": being made (takes ~15 s the first time); ask again in a few seconds. */
  status: "ready" | "rendering" | "unavailable";
  /** Animated WebP to play on the page. */
  webpUrl?: string;
  /** A GIF that downloads when opened, to save and share. */
  gifUrl?: string;
}

let demoAnimationAsks = 0;

/**
 * Start (or check on) the animated version of your mandala. The server draws it in the background
 * and, like the still, only the lit tiles carry artwork. Ask again every few seconds until "ready".
 */
export async function getMandalaAnimation(): Promise<MandalaAnimation> {
  if (PREVIEW) {
    const there = (await fetch("/dev-preview/animated.webp", { method: "HEAD" })).ok;
    return there
      ? { status: "ready", webpUrl: "/dev-preview/animated.webp", gifUrl: "/dev-preview/animated.webp" }
      : { status: "unavailable" };
  }
  if (DEMO) {
    demoAnimationAsks += 1;
    if (demoAnimationAsks < 3) return { status: "rendering" }; // pretend it takes a moment
    return { status: "ready", webpUrl: "/demo/mandala-23-animated.webp", gifUrl: "/demo/mandala-23-animated.webp" };
  }
  const r = await callApi<{ status: MandalaAnimation["status"]; webp_url?: string; gif_url?: string }>(
    "/mandala-animation",
    {},
  );
  return { status: r.status, webpUrl: r.webp_url, gifUrl: r.gif_url };
}

/* ── Instagram feed (side panel) ── */

export interface InstagramMedia {
  type: "image" | "video";
  url: string;
  /** A still to show before a video plays. */
  posterUrl?: string;
}

export interface InstagramPost {
  id: string;
  /** The post on instagram.com; "View on Instagram" opens this. */
  permalink: string;
  caption: string;
  /** ISO date the post was published. */
  postedAt: string;
  /** One item, or several for a carousel. */
  media: InstagramMedia[];
}

export interface InstagramPage {
  posts: InstagramPost[];
  /** Pass this back to get the next page; null when there are no more. */
  next: string | null;
}

/**
 * One page of the posts shown in the side panel, newest first. Pass the previous page's `next` to scroll on.
 * The texts service decides WHICH posts qualify (so an older, unrelated post never appears here); this just
 * shows what it sends: { posts: [{ id, permalink, caption, posted_at, media: [{ type, url, poster_url }] }], next }.
 * That route isn't built yet, so until it is the panel quietly shows its empty state.
 */
export async function getInstagramPosts(cursor: string | null = null): Promise<InstagramPage> {
  if (DEMO) return (await import("./demoInstagram")).demoInstagram(cursor);
  try {
    const r = await callApi<{
      posts: { id: string; permalink: string; caption?: string; posted_at: string; media: { type: "image" | "video"; url: string; poster_url?: string }[] }[];
      next?: string | null;
    }>("/instagram-posts", { cursor });
    return {
      next: r.next ?? null,
      posts: r.posts.map((p) => ({
        id: p.id,
        permalink: p.permalink,
        caption: p.caption ?? "",
        postedAt: p.posted_at,
        media: p.media.map((m) => ({ type: m.type, url: m.url, posterUrl: m.poster_url })),
      })),
    };
  } catch (e) {
    console.warn("Instagram posts unavailable:", e);
    return { posts: [], next: null };
  }
}
