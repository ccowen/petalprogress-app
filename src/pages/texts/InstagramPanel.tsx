import { useCallback, useEffect, useRef, useState } from "react";
import { getInstagramPosts, type InstagramPost } from "../../texts/api";
import { INSTAGRAM_HANDLE, INSTAGRAM_PROFILE_URL } from "../../texts/config";
import s from "./mandalaView.module.css";
import ig from "./instagram.module.css";

/** Only ever send people to instagram.com; anything else from the feed falls back to the profile. */
function instagramUrl(url: string): string {
  return /^https:\/\/(www\.)?instagram\.com\//.test(url) ? url : INSTAGRAM_PROFILE_URL;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

/**
 * The side panel: posts to scroll through, newest first. Click one to read it here; from there
 * "View on Instagram" opens the post itself. Loads more as you reach the end.
 */
export function InstagramPanel() {
  const [posts, setPosts] = useState<InstagramPost[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);

  const apply = useCallback((page: { posts: InstagramPost[]; next: string | null }) => {
    setPosts((prev) => [...prev, ...page.posts.filter((p) => !prev.some((q) => q.id === p.id))]);
    setNext(page.next);
    setLoading(false);
  }, []);

  // Later pages, as you scroll.
  const load = useCallback(
    async (cursor: string) => {
      if (busy.current) return;
      busy.current = true;
      setLoading(true);
      apply(await getInstagramPosts(cursor));
      busy.current = false;
    },
    [apply],
  );

  // The first page.
  useEffect(() => {
    let live = true;
    void getInstagramPosts(null).then((page) => live && apply(page));
    return () => {
      live = false;
    };
  }, [apply]);

  // Infinite scroll: when the end of the list comes into view, fetch the next page.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !next) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) void load(next);
      },
      { root: scrollRef.current, rootMargin: "120px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [next, load, posts.length]);

  return (
    <aside className={s.side} aria-label="Instagram">
      <div className={s.sideScroll} ref={scrollRef}>
        <h2 className={s.sideTitle}>On Instagram</h2>
        <p className={s.sideNote}>Prompt takeaways and practice notes.</p>

        {posts.length === 0 && !loading && (
          <p className={ig.empty}>Nothing here yet. New posts will show up as they're shared.</p>
        )}

        <div className={ig.list}>
          {posts.map((p, i) => (
            <button key={p.id} type="button" className={ig.post} onClick={() => setOpen(i)} aria-label={`Open post from ${formatDate(p.postedAt)}`}>
              <img className={ig.thumb} src={p.media[0]?.posterUrl ?? p.media[0]?.url} alt={p.caption.slice(0, 120)} loading="lazy" />
              <span className={ig.date}>{formatDate(p.postedAt)}</span>
            </button>
          ))}
        </div>

        {next && <div ref={sentinelRef} className={ig.more}>{loading ? "Loading…" : " "}</div>}

        <a className={ig.follow} href={INSTAGRAM_PROFILE_URL} target="_blank" rel="noopener noreferrer">
          Follow @{INSTAGRAM_HANDLE} on Instagram ↗
        </a>
      </div>

      {open !== null && posts[open] && (
        <PostViewer posts={posts} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </aside>
  );
}

function PostViewer({
  posts,
  index,
  onIndex,
  onClose,
}: {
  posts: InstagramPost[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const post = posts[index];
  const [shown, setShown] = useState({ id: post.id, n: 0 }); // which picture of a carousel
  const n = shown.id === post.id ? shown.n : 0;
  const item = post.media[Math.min(n, post.media.length - 1)];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      else if (e.key === "ArrowRight" && index < posts.length - 1) onIndex(index + 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, posts.length, onIndex, onClose]);

  return (
    <div className={ig.scrim} onClick={onClose}>
      <div className={ig.viewer} role="dialog" aria-modal="true" aria-label="Instagram post" onClick={(e) => e.stopPropagation()}>
        <button type="button" className={ig.close} aria-label="Close" onClick={onClose} autoFocus>
          ×
        </button>
        <div className={ig.mediaWrap}>
          {item?.type === "video" ? (
            <video className={ig.media} src={item.url} poster={item.posterUrl} controls playsInline />
          ) : (
            <img className={ig.media} src={item?.url} alt={post.caption.slice(0, 120)} />
          )}
          {post.media.length > 1 && (
            <div className={ig.dots}>
              {post.media.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`${ig.dot} ${i === n ? ig.dotOn : ""}`}
                  aria-label={`Picture ${i + 1} of ${post.media.length}`}
                  onClick={() => setShown({ id: post.id, n: i })}
                />
              ))}
            </div>
          )}
        </div>
        <div className={ig.body}>
          <div className={ig.meta}>
            @{INSTAGRAM_HANDLE} · {formatDate(post.postedAt)}
          </div>
          <p className={ig.caption}>{post.caption}</p>
          <div className={ig.actions}>
            <a className={ig.igBtn} href={instagramUrl(post.permalink)} target="_blank" rel="noopener noreferrer">
              View on Instagram ↗
            </a>
            <div className={ig.nav}>
              <button type="button" className={ig.navBtn} aria-label="Previous post" disabled={index === 0} onClick={() => onIndex(index - 1)}>
                ‹
              </button>
              <button
                type="button"
                className={ig.navBtn}
                aria-label="Next post"
                disabled={index === posts.length - 1}
                onClick={() => onIndex(index + 1)}
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
