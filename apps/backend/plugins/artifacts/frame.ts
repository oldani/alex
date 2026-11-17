// An HTML artifact as its frame loads it: the stored version with a small bootstrap script in front, served by
// `/artifact-frame` under a CSP that sandboxes it. The page gets an opaque origin: no cookie, no `/chord`, no app DOM.

/** The `channel` of every message the frame posts to the page that shows it. */
export const FRAME_CHANNEL = "alex-artifact";

/**
 * The only hosts a page may load from: public CDNs and Google Fonts. An opaque origin is no network boundary, and
 * `https:` alone would let a page send requests to HTTPS services on the owner's machine or network, the app's
 * origin included. Everything else, `fetch` included, is blocked. WebRTC is outside CSP's reach.
 */
export const FRAME_HOSTS = {
  libraries: [
    "https://cdn.jsdelivr.net",
    "https://unpkg.com",
    "https://cdnjs.cloudflare.com",
    "https://esm.sh",
  ],
  styles: ["https://fonts.googleapis.com"],
  fonts: ["https://fonts.gstatic.com"],
} as const;

const { libraries, styles, fonts } = FRAME_HOSTS;
const sources = (...lists: readonly (readonly string[])[]) =>
  lists.flat().join(" ");
/**
 * The frame's CSP. `allow-forms` lets a form fire `submit` for the page's own handler; `form-action 'none'` keeps a
 * submission from going anywhere. No popups, frames, plugins, or `unsafe-eval`.
 */
export const FRAME_CSP = [
  "default-src 'none'",
  `script-src 'unsafe-inline' 'wasm-unsafe-eval' ${sources(libraries)}`,
  `style-src 'unsafe-inline' ${sources(libraries, styles)}`,
  `img-src data: blob: ${sources(libraries)}`,
  `font-src data: ${sources(libraries, fonts)}`,
  `media-src data: blob: ${sources(libraries)}`,
  `connect-src ${sources(libraries)}`,
  "worker-src blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "sandbox allow-scripts allow-forms allow-modals allow-pointer-lock",
].join("; ");

/**
 * Runs in the frame before the page: reports the content height (for cards sized to their content) and an Escape the
 * page didn't handle itself (key events inside a frame never reach the app). Plain JavaScript: it ships as written.
 */
const BOOTSTRAP = `(() => {
  const channel = ${JSON.stringify(FRAME_CHANNEL)};
  const post = (message) => {
    try { parent.postMessage({ channel, ...message }, "*"); } catch {}
  };
  let reported = 0;
  const measure = () => {
    const root = document.documentElement;
    if (!root) return;
    // Measured without the scrollbar: a narrower page would report a taller height and keep the scrollbar.
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    const height = Math.ceil(Math.max(
      root.getBoundingClientRect().height,
      document.body ? document.body.scrollHeight : 0,
    ));
    root.style.overflow = overflow;
    if (height === reported) return;
    reported = height;
    post({ type: "size", height });
  };
  const observe = () => {
    try {
      const observer = new ResizeObserver(measure);
      observer.observe(document.documentElement);
      if (document.body) observer.observe(document.body);
    } catch {}
    measure();
  };
  addEventListener("load", measure);
  addEventListener("resize", measure);
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", observe);
  else observe();
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // After the page's own handlers: one that closes the page's own dialog calls preventDefault.
    setTimeout(() => {
      if (!event.defaultPrevented) post({ type: "escape" });
    });
  });
})();`;

/**
 * `html` with the bootstrap at the top of its head, or after its doctype and `<html>` tag so the page keeps
 * standards mode; the stored source unchanged.
 */
export function framePage(html: string): string {
  const script = `<script>${BOOTSTRAP}</script>`;
  const at =
    /<head(?:\s[^>]*)?>/i.exec(html) ??
    /^\s*(?:<!doctype[^>]*>\s*)?(?:<html(?:\s[^>]*)?>)?/i.exec(html);
  const end = at ? at.index + at[0].length : 0;
  return `${html.slice(0, end)}${script}${html.slice(end)}`;
}

/** What the frame shows when a version couldn't be read for another reason than it being absent. */
export const UNAVAILABLE_PAGE = `<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;color:#555;padding:16px}</style><p>Couldn't load this artifact. <button onclick="location.reload()">Try again</button></p>`;
