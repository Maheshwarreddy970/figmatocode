// Shared between the sandboxed preview and the exported React callback ref.
// The editor mounts via createPortal, so every observer belongs to the frame.
const observe = `
  const view = root.ownerDocument.defaultView;
  if (!view?.IntersectionObserver || !view.MutationObserver) return;
  const reduced = view.matchMedia("(prefers-reduced-motion: reduce)");
  const selector = "[data-fp-reveal]";
  const observer = new view.IntersectionObserver((entries) => {
    let row = -Infinity, index = 0;
    entries.sort((a,b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      if (!isIntersecting || !target.hasAttribute("data-fp-pending")) continue;
      if (boundingClientRect.top - row > 90) { row = boundingClientRect.top; index = 0; }
      target.removeAttribute("data-fp-pending");
      target.setAttribute("data-fp-shown", String(Math.min(index++, 4)));
      observer.unobserve(target);
    }
  }, { rootMargin: "0px 0px -3% 0px" });
  const register = () => {
    for (const el of root.querySelectorAll(selector)) {
      if (reduced.matches) {
        el.removeAttribute("data-fp-pending");
        el.removeAttribute("data-fp-shown");
        observer.unobserve(el);
      } else if (!el.hasAttribute("data-fp-shown") && !el.hasAttribute("data-fp-pending")) {
        if (view.getComputedStyle(el).display === "contents") continue;
        el.setAttribute("data-fp-pending", "");
        observer.observe(el);
      }
    }
  };
  register();
  const changes = new view.MutationObserver(records => {
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (!(node instanceof view.Element)) continue;
        observer.unobserve(node);
        for (const el of node.querySelectorAll(selector)) observer.unobserve(el);
        node.removeAttribute("data-fp-pending");
        for (const el of node.querySelectorAll("[data-fp-pending]")) el.removeAttribute("data-fp-pending");
      }
    }
    if (records.some(record => Array.from(record.addedNodes).some(n => n.nodeType === 1))) register();
  });
  changes.observe(root, { childList: true, subtree: true });
  reduced.addEventListener("change", register);
  return () => {
    observer.disconnect();
    changes.disconnect();
    reduced.removeEventListener("change", register);
    for (const el of root.querySelectorAll("[data-fp-pending]")) el.removeAttribute("data-fp-pending");
  };`

export const templateMotionSource = `"use client";

export function connectMotion(root: HTMLElement | null) {
  if (!root) return;${observe}
}

`
export const templatePreviewMotion = `document.addEventListener("DOMContentLoaded", () => {
  const root = document.getElementById("content");
  if (!root) return;${observe}
}, {once:true});`

export const templateMotionCSS = `@keyframes fp-enter {from {opacity:0; translate:0 18px}}
@keyframes fp-zoom {from {opacity:0; scale:.93;rotate:-3deg}}
@media (prefers-reduced-motion:no-preference) {
  html:has(#content) {scroll-behavior:smooth}
  #content [data-fp-pending]:not(:focus-within) {opacity:0}
  #content [data-fp-shown] {animation:fp-enter 780ms cubic-bezier(.22,1,.36,1) var(--fp-delay,0ms) backwards}
  #content [data-fp-reveal="pop"][data-fp-shown] {animation-name:fp-zoom}
  #content [data-fp-shown="1"] {--fp-delay:75ms}
  #content [data-fp-shown="2"] {--fp-delay:150ms}
  #content [data-fp-shown="3"] {--fp-delay:225ms}
  #content [data-fp-shown="4"] {--fp-delay:300ms}
  #content [data-fp-shown]:focus-within {animation:none}
}`
