import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Link, useNavigate } from "react-router";
import lotus from "@petalprogress/ui/assets/logo/lotus-header.png";
import {
  DEMO,
  getMandalaAnimation,
  getMandalaView,
  isSignedIn,
  PREVIEW,
  resetDemo,
  signOut,
  type MandalaAnimation,
  type MandalaTile,
  type MandalaView,
  type PromptCategory,
} from "../../texts/api";
import { TILES, TILE_PATH, TILE_VIEWBOX } from "../../texts/mandalaTiles";
import { Butterfly } from "./Butterfly";
import { InstagramPanel } from "./InstagramPanel";
import { SHOW_INSTAGRAM_PANEL } from "../../texts/config";
import t from "./texts.module.css";
import s from "./mandalaView.module.css";

/** The mandala is a circle of this radius around (320, 320) in that space. On the page it floats: just the circle
    with a cream ring out to RING_RADIUS. The GIF's orange background, corner marks and the name-and-date strip
    stay in the picture for "Save to share". */
const DISC_RADIUS = 300;
const RING_RADIUS = 314;

const CATEGORY_LABEL: Record<PromptCategory, string> = {
  inward: "Inward",
  outward: "Outward",
  growth: "Growth",
};

/** /guided-journal/mandala — where you land after signing in. */
export default function MandalaViewPage() {
  const navigate = useNavigate();
  const [view, setView] = useState<MandalaView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [hovered, setHovered] = useState<{ tile: MandalaTile; x: number; y: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Animate: idle -> making (server draws it, ~15 s the first time) -> playing.
  const [anim, setAnim] = useState<MandalaAnimation | null>(null);
  const [making, setMaking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [replays, setReplays] = useState(0);
  const [animNote, setAnimNote] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const pickerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  // Where the popup sits: beside the chosen tile, never on top of it.
  const [popupAt, setPopupAt] = useState<{ x: number; y: number; above: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!(await isSignedIn())) {
        navigate("/guided-journal/signin", { replace: true });
        return;
      }
      const v = await getMandalaView();
      if (!live) return;
      setView(v);
    })().catch((e) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [navigate]);

  // Escape closes the menu, the dropdown and the popup.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      setPickerOpen(false);
      setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menuOpen]);

  function placeFor(id: string) {
    const el = document.querySelector(`[data-tile-id="${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const half = Math.min(460, window.innerWidth - 32) / 2;
    const svg = document.querySelector("[data-mandala]")?.getBoundingClientRect();
    const bounds =
      svg && svg.width >= half * 2
        ? { left: svg.left, right: svg.right }
        : { left: 16, right: window.innerWidth - 16 };
    const above = r.top + r.height / 2 > window.innerHeight / 2;
    return {
      // Stay inside the mandala's own width where there is room, else inside the window.
      x: Math.min(
        Math.max(r.left + r.width / 2, bounds.left + half),
        Math.max(bounds.right - half, bounds.left + half),
      ),
      y: (above ? r.top - 12 : r.bottom + 12) + window.scrollY,
      above,
    };
  }

  function choose(id: string) {
    setPlaying(false);
    setSelectedId(id);
    setHovered(null);
    setPopupAt(placeFor(id));
  }

  useEffect(() => {
    if (!selectedId) return;
    const onResize = () => setPopupAt(placeFor(selectedId));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [selectedId]);

  // A click outside the popup, the dropdown or a tile dismisses the popup
  // (clicking another tile just switches to it).
  useEffect(() => {
    if (!selectedId) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element;
      if (popupRef.current?.contains(el) || pickerRef.current?.contains(el) || el.closest("[data-tile]")) return;
      setSelectedId(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [selectedId]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [pickerOpen]);

  const byTile = useMemo(() => new Map(view?.tiles.map((t) => [t.tileId, t])), [view]);
  const selected = selectedId ? byTile.get(selectedId) ?? null : null;
  const selectedTile = TILES.find((x) => x.id === selectedId) ?? null;
  const shown = selected ? null : (hovered?.tile ?? null);

  function showAt(tile: MandalaTile, el: Element, e?: ReactPointerEvent) {
    if (selectedId) return;
    const r = el.getBoundingClientRect();
    setHovered({ tile, x: e?.clientX ?? r.left + r.width / 2, y: e?.clientY ?? r.top });
  }

  async function animate() {
    setAnimNote(null);
    if (anim?.status === "ready") {
      setPlaying(true);
      setReplays((n) => n + 1);
      return;
    }
    setMaking(true);
    try {
      for (let tries = 0; tries < 60 && alive.current; tries++) {
        const r = await getMandalaAnimation();
        if (r.status === "ready") {
          setAnim(r);
          setPlaying(true);
          setSelectedId(null);
          return;
        }
        if (r.status === "unavailable") {
          setAnimNote("The animation isn't available right now. Please try again later.");
          return;
        }
        await new Promise((res) => setTimeout(res, 3000));
      }
      if (alive.current) setAnimNote("That's taking longer than usual. Please try again in a minute.");
    } catch (e) {
      if (alive.current) setAnimNote(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      if (alive.current) setMaking(false);
    }
  }

  const signOutAndLeave = async () => {
    await signOut();
    navigate("/guided-journal/signin", { replace: true });
  };

  if (error) {
    return (
      <main className={s.page}>
        <p className={s.error} role="alert">
          {error}{" "}
          <button type="button" className={s.linkBtn} onClick={signOutAndLeave}>
            Sign out
          </button>
        </p>
      </main>
    );
  }

  const done = view?.promptsDone ?? 0;
  const answered = view ? [...view.tiles].sort((a, b) => b.promptIndex - a.promptIndex) : [];

  return (
    <main className={s.page}>
      {PREVIEW && (
        <div className={t.demoBanner}>
          Preview: a real subscriber's progress with sample answers. No names or words are shown.
        </div>
      )}
      {DEMO && (
        <div className={t.demoBanner}>
          Demo mode: no texts are sent and nothing is charged.{" "}
          <button
            type="button"
            className={t.demoReset}
            onClick={() => {
              resetDemo();
              window.location.assign("/guided-journal");
            }}
          >
            Reset demo
          </button>
        </div>
      )}
      <header className={s.top}>
        <Link to="/guided-journal/mandala" className={s.wordmark}>
          <img className={s.wordmarkIcon} src={lotus} alt="" /> PetalProgress
        </Link>
        <div className={s.me} ref={menuRef}>
          {view?.displayName && <span className={s.hi}>Hi {view.displayName}!</span>}
          <button
            type="button"
            className={s.avatar}
            aria-label="Your account"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              setMenuOpen((o) => !o);
              setPickerOpen(false);
            }}
          >
            <Butterfly className={s.avatarFly} />
          </button>
          {menuOpen && (
            <ul className={s.menu} role="menu">
              <li role="none">
                <Link to="/guided-journal/account" className={s.menuItem} role="menuitem">
                  Settings
                </Link>
              </li>
              <li role="none">
                <button type="button" className={s.menuItem} role="menuitem" onClick={signOutAndLeave}>
                  Sign out
                </button>
              </li>
            </ul>
          )}
        </div>
      </header>

      {/* The mandala floats on the left; the Instagram panel on the right is as tall as the mandala itself. */}
      <section className={`${s.layout} ${SHOW_INSTAGRAM_PANEL ? "" : s.solo}`}>
        <div className={s.card}>
        <svg
          className={`${s.mandala} ${selected ? s.mandalaFocus : ""} ${view?.imageUrl ? s.withImage : ""}`}
          viewBox={`0 0 ${TILE_VIEWBOX} ${TILE_VIEWBOX}`}
          data-mandala
          role="group"
          aria-label="Your mandala, 147 tiles"
          onPointerLeave={() => setHovered(null)}
        >
          {view?.imageUrl && (
            <>
              <defs>
                <clipPath id="mandala-disc">
                  <circle cx="320" cy="320" r={DISC_RADIUS} />
                </clipPath>
                {/* Outlines are drawn only where a lit tile borders something unlit (or the edge): this mask is
                    everything except the lit tiles, so the shared edge between two lit tiles gets no line. The
                    thin black stroke closes the hairline gaps between neighbouring tiles. */}
                <mask id="outside-lit" maskUnits="userSpaceOnUse" x="0" y="0" width={TILE_VIEWBOX} height={TILE_VIEWBOX}>
                  <rect width={TILE_VIEWBOX} height={TILE_VIEWBOX} fill="white" />
                  {view.tiles.map((lt) => (
                    <path key={lt.tileId} d={TILE_PATH[lt.tileId]} fill="black" stroke="black" strokeWidth="0.8" />
                  ))}
                </mask>
              </defs>
              <g clipPath="url(#mandala-disc)">
                {/* The real artwork, rendered by the server for the lit tiles only: every other tile in this
                    picture is a flat colour, so there is nothing hidden here to uncover. */}
                <image
                  key={playing ? `play-${replays}` : "still"}
                  href={playing && anim?.webpUrl ? anim.webpUrl : view.imageUrl}
                  x="0"
                  y="0"
                  width={TILE_VIEWBOX}
                  height={TILE_VIEWBOX}
                  preserveAspectRatio="xMinYMin slice"
                  className={s.art}
                  aria-hidden="true"
                />
                {selectedTile && (
                  <>
                    <clipPath id="selected-tile">
                      <path d={selectedTile.d} />
                    </clipPath>
                    <image
                      href={view.imageUrl}
                      x="0"
                      y="0"
                      width={TILE_VIEWBOX}
                      height={TILE_VIEWBOX}
                      preserveAspectRatio="xMinYMin slice"
                      clipPath="url(#selected-tile)"
                      aria-hidden="true"
                      pointerEvents="none"
                    />
                  </>
                )}
                <g mask="url(#outside-lit)" className={`${s.outline} ${playing ? s.outlineHidden : ""}`} pointerEvents="none">
                  {view.tiles.map((lt) => (
                    <path key={lt.tileId} d={TILE_PATH[lt.tileId]} fill="none" strokeWidth="1.8" />
                  ))}
                </g>
              </g>
              {/* The cream ring around the circle: a thick stroke from the disc's edge out to RING_RADIUS. */}
              <circle
                cx="320"
                cy="320"
                r={(DISC_RADIUS + RING_RADIUS) / 2}
                fill="none"
                strokeWidth={RING_RADIUS - DISC_RADIUS}
                className={s.ringStroke}
                pointerEvents="none"
              />
            </>
          )}
          {[...TILES].sort((x, y) => Number(x.id === selectedId) - Number(y.id === selectedId)).map((t) => {
            const lit = byTile.get(t.id);
            if (!lit) return <path key={t.id} d={t.d} className={s.tileDark} />;
            const pick = () => choose(t.id);
            return (
              <path
                key={t.id}
                d={t.d}
                data-tile
                data-tile-id={t.id}
                tabIndex={0}
                role="button"
                aria-label={`Prompt ${lit.promptIndex}: ${lit.prompt}`}
                className={`${s.tile} ${s[lit.category]} ${selectedId === t.id ? s.tileSelected : ""}`}
                onPointerEnter={(e) => showAt(lit, e.currentTarget, e)}
                onPointerMove={(e) => showAt(lit, e.currentTarget, e)}
                onFocus={(e) => showAt(lit, e.currentTarget)}
                onBlur={() => setHovered(null)}
                onClick={pick}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    pick();
                  }
                }}
              />
            );
          })}
        </svg>

        <div className={s.controls}>
        <p className={s.hint}>Hover over a tile or pick a prompt.</p>
        {view && done > 0 && (
          <div className={s.animRow}>
            {view.imageUrl &&
              (playing ? (
                <button type="button" className={s.animBtn} onClick={() => setPlaying(false)}>
                  Stop
                </button>
              ) : (
                <button type="button" className={s.animBtn} disabled={making} onClick={animate}>
                  {making ? "Making your animation…" : anim?.status === "ready" ? "Play again" : "Animate"}
                </button>
              ))}
            <div className={s.pickerWrap} ref={pickerRef}>
              <button
                type="button"
                className={s.animBtn}
                aria-haspopup="listbox"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((o) => !o)}
              >
                {selected ? `Prompt ${selected.promptIndex}` : "Choose a prompt"} <span aria-hidden="true">▴</span>
              </button>
              {pickerOpen && (
                <ul className={s.pickerList} role="listbox" aria-label="Your prompts">
                  {answered.map((tl) => (
                    <li key={tl.tileId} role="option" aria-selected={selectedId === tl.tileId}>
                      <button
                        type="button"
                        className={`${s.pickerItem} ${selectedId === tl.tileId ? s.pickerItemOn : ""}`}
                        onClick={() => {
                          choose(tl.tileId);
                          setPickerOpen(false);
                        }}
                      >
                        <span className={`${s.swatch} ${s[tl.category]}`} />
                        <span>
                          <span className={s.promptRowNum}>{tl.promptIndex}.</span> {tl.prompt}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {view.imageUrl && anim?.status === "ready" && anim.gifUrl && (
              <a className={s.animBtn} href={anim.gifUrl} download="my-mandala.gif">
                Save to share
              </a>
            )}
          </div>
        )}
        {making && <p className={s.animNote}>The first time takes about 15 seconds.</p>}
        {animNote && (
          <p className={s.animNote} role="alert">
            {animNote}
          </p>
        )}
        </div>
        </div>
        {SHOW_INSTAGRAM_PANEL && <InstagramPanel />}
      </section>

      {shown && hovered && (
        <div
          className={s.tooltip}
          role="tooltip"
          style={{
            left: Math.min(Math.max(hovered.x, 160), window.innerWidth - 160),
            top: hovered.y,
          }}
        >
          <TileText tile={shown} />
        </div>
      )}

      {/* ── Popup for the chosen prompt: X, Escape or a click outside closes it ── */}
      {selected && popupAt && (
        <div
          className={s.popup}
          ref={popupRef}
          style={{ left: popupAt.x, top: popupAt.y, transform: `translate(-50%, ${popupAt.above ? "-100%" : "0"})` }}
          role="dialog"
          aria-label={`Prompt ${selected.promptIndex}`}
        >
          <button type="button" className={s.popupClose} aria-label="Close" onClick={() => setSelectedId(null)}>
            ×
          </button>
          <TileText tile={selected} />
        </div>
      )}
    </main>
  );
}

function TileText({ tile }: { tile: MandalaTile }) {
  return (
    <>
      <div className={s.kicker}>
        {CATEGORY_LABEL[tile.category]} · prompt {tile.promptIndex}
      </div>
      <p className={s.promptText}>{tile.prompt}</p>
      <p className={s.answerText}>{tile.answer ?? "No answer yet."}</p>
    </>
  );
}
