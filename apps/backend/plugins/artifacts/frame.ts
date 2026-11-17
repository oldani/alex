// Adapted from pi/apps/p2/plugins/artifacts/frame.ts (MIT).
// An HTML artifact as its frame loads it: the stored version with the diagnostics script in front, served by
// `/artifact-frame` under a CSP that sandboxes it. The page gets an opaque origin: no cookie, no `/chord`, no app DOM.

/** The `channel` of every message the frame posts to the page that shows it. */
export const FRAME_CHANNEL = "alex-artifact";

// Console errors and warnings, uncaught errors, CSP violations, and the document's content height (level "size",
// for cards sized to their content). Measured without the scrollbar: a narrower page would report a taller height and
// keep the scrollbar once the frame grows to it. A lone image or SVG fills the frame's width.
const DIAGNOSTIC_SCRIPT = `(()=>{const channel=${JSON.stringify(FRAME_CHANNEL)};const post=(message)=>{try{parent.postMessage({channel,...message},"*")}catch{}};const send=(level,args)=>post({level,message:args.map(value=>{try{return typeof value==="string"?value:JSON.stringify(value)}catch{return String(value)}}).join(" ").slice(0,4000)});for(const level of ["error","warn"]){const original=console[level];console[level]=(...args)=>{send(level,args);original.apply(console,args)}}addEventListener("error",event=>send("error",[event.message,event.filename&&(event.filename+":"+event.lineno+":"+event.colno)].filter(Boolean)));addEventListener("unhandledrejection",event=>send("error",[event.reason?.stack||event.reason||"Unhandled promise rejection"]));addEventListener("securitypolicyviolation",event=>send("csp",[event.violatedDirective,event.blockedURI||"blocked"]));const fit=()=>{const style=document.createElement("style");style.textContent=":where(body>svg[viewBox]:only-child,body>img:only-child){display:block;width:100%;height:auto}";(document.head||document.documentElement).prepend(style)};try{fit()}catch{}let reported=0;const measure=()=>{const root=document.documentElement;if(!root)return;const overflow=root.style.overflow;root.style.overflow="hidden";let height=Math.max(root.getBoundingClientRect().height,document.body?document.body.scrollHeight:0);root.style.overflow=overflow;height=Math.ceil(height);if(height===reported)return;reported=height;post({level:"size",message:"",height})};const observe=()=>{try{const observer=new ResizeObserver(measure);observer.observe(document.documentElement);if(document.body)observer.observe(document.body)}catch{}measure()};addEventListener("load",measure);addEventListener("resize",measure);if(document.readyState==="loading")addEventListener("DOMContentLoaded",observe);else observe();})();`;

/**
 * The frame's CSP: scripts and https CDN resources, nothing of the app's origin, no frames or plugins. `allow-forms`
 * lets a form fire `submit` for the page's own handler; `form-action 'none'` keeps a submission from going anywhere.
 */
export const FRAME_CSP =
  "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' https:; style-src 'unsafe-inline' https:; img-src data: blob: https:; font-src data: https:; media-src data: blob: https:; connect-src https:; worker-src blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-forms allow-modals allow-pointer-lock";

/**
 * `html` with the diagnostics at the top of its head, or after its doctype and `<html>` tag so the page keeps
 * standards mode; the stored source unchanged.
 */
export function framePage(html: string): string {
  const script = `<script>${DIAGNOSTIC_SCRIPT}</script>`;
  const at =
    /<head(?:\s[^>]*)?>/i.exec(html) ??
    /^\s*(?:<!doctype[^>]*>\s*)?(?:<html(?:\s[^>]*)?>)?/i.exec(html);
  const end = at ? at.index + at[0].length : 0;
  return `${html.slice(0, end)}${script}${html.slice(end)}`;
}
