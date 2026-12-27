// Inlined into each generated TSX file; no runtime sidecar is exported.
export const interactiveMotionSource = `
function connectInteractiveMotion(root: HTMLElement) {
 const view = root.ownerDocument.defaultView;
 if (!view) return;
 const reduced = view.matchMedia('(prefers-reduced-motion: reduce)');
 const cleanups: (() => void)[] = [];
 const scrollTasks: (() => void)[] = [];
 const motions: (() => void)[] = [];
 const on = (node: EventTarget, name: string, handler: EventListener) => {node.addEventListener(name, handler);cleanups.push(()=>node.removeEventListener(name, handler))};
 root.querySelectorAll<HTMLElement>('[data-fp-scroll-color]').forEach(nav=>{
  const initial=nav.style.backgroundColor;
  scrollTasks.push(()=>{nav.style.backgroundColor=view.scrollY>40 ? nav.dataset.fpScrollColor! : initial});
  cleanups.push(()=>nav.style.backgroundColor=initial);
 });
 root.querySelectorAll<HTMLElement>('[data-fp-slideshow]').forEach(gallery=>{
  const slides=[...gallery.querySelectorAll<HTMLElement>('[data-fp-slide]')];
  const dots=[...gallery.querySelectorAll<HTMLElement>('[data-fp-photo]')];
  let index=0, timer=0, paused=false;
  const show=(next: number)=>{index=(next+slides.length)%slides.length;slides.forEach((slide,i)=>{slide.style.opacity=String(i===index?1:0);slide.style.transition=reduced.matches?'none':'opacity '+Number(gallery.dataset.fpFade)+'ms ease';slide.setAttribute('aria-hidden',String(i!==index))});dots.forEach((dot,i)=>dot.setAttribute('aria-current',String(i===index)))};
  const restart=()=>{view.clearInterval(timer);const delay=Number(gallery.dataset.fpSlideshow);if(delay&&!reduced.matches&&!paused&&!root.ownerDocument.hidden) timer=view.setInterval(()=>show(index+1),delay)};
  dots.forEach((dot,i)=>on(dot,'click',()=>{show(i);restart()}));
  on(gallery,'pointerenter',()=>{paused=true;restart()});on(gallery,'pointerleave',()=>{paused=false;restart()});
  on(gallery,'focusin',()=>{paused=true;restart()});on(gallery,'focusout',()=>{paused=false;restart()});
  on(root.ownerDocument,'visibilitychange',restart);
  motions.push(()=>{show(index);restart()});show(0);restart();cleanups.push(()=>view.clearInterval(timer));
 });
 root.querySelectorAll<HTMLElement>('[data-fp-compare]').forEach(box=>{
  const layer=box.querySelector<HTMLElement>('[data-fp-compare-layer]'),position=box.querySelector<HTMLElement>('[data-fp-compare-position]'),handle=box.querySelector<HTMLElement>('[data-fp-compare-handle]');
  if(!layer||!position||!handle)return;
  let value=50, drag=false;
  const set=(n: number)=>{value=Math.max(0,Math.min(100,n));layer.style.clipPath='inset(0 '+(100-value)+'% 0 0)';position.style.left=value+'%';handle.setAttribute('aria-valuenow',String(Math.round(value)))};
  const move=(event: Event)=>{const e=event as PointerEvent;const rect=box.getBoundingClientRect();if(rect.width)set((e.clientX-rect.left)/rect.width*100)};
  on(box,'pointerdown',e=>{drag=true;box.setPointerCapture((e as PointerEvent).pointerId);move(e)});
  on(box,'pointermove',e=>{if(drag)move(e)});on(box,'pointerup',()=>{drag=false});on(box,'pointercancel',()=>{drag=false});
  on(handle,'keydown',event=>{const e=event as KeyboardEvent;const n=e.key==='Home'?0:e.key==='End'?100:e.key==='ArrowLeft'?value-5:e.key==='ArrowRight'?value+5:null;if(n!==null){e.preventDefault();set(n)}});
 });
 root.querySelectorAll<HTMLElement>('[data-fp-ticker]').forEach(track=>{
  const original=[...track.children];
  if(!original.length)return;
  const clones=original.map(child=>{const clone=child.cloneNode(true) as HTMLElement;clone.setAttribute('aria-hidden','true');clone.setAttribute('inert','');clone.removeAttribute('id');clone.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));track.append(clone);return clone});
  let animation: Animation | undefined;
  const start=()=>{animation?.cancel();if(reduced.matches)return;const distance=clones[0].offsetLeft-(original[0] as HTMLElement).offsetLeft;if(distance>0)animation=track.animate([{transform:'translateX(0)'},{transform:'translateX(-'+distance+'px)'}],{duration:distance/35*1000,iterations:Infinity,easing:'linear'})};
  on(track,'pointerenter',()=>animation?.pause());on(track,'pointerleave',()=>animation?.play());on(track,'focusin',()=>animation?.pause());on(track,'focusout',()=>animation?.play());
  motions.push(start);const observer=new view.ResizeObserver(start);observer.observe(track);start();cleanups.push(()=>{observer.disconnect();animation?.cancel();clones.forEach(n=>n.remove())});
 });
 root.querySelectorAll<HTMLElement>('[data-fp-scroll-words]').forEach(group=>{
  const words=[...group.querySelectorAll<HTMLElement>('[data-fp-word]')];
  scrollTasks.push(()=>{const rect=group.getBoundingClientRect();const progress=(view.innerHeight*.85-rect.top)/(view.innerHeight*.45+rect.height);words.forEach((word,i)=>{const dim=Number(word.dataset.fpWord);word.style.opacity=String(reduced.matches?1:dim+(1-dim)*Math.max(0,Math.min(1,progress*words.length-i)))})});
 });
 root.querySelectorAll<HTMLElement>('[data-fp-archive]').forEach(stage=>{
  const track=stage.parentElement!,cards=[...stage.querySelectorAll<HTMLElement>('figure')];
  const originals=cards.map(n=>n.style.transform);
  scrollTasks.push(()=>{if(reduced.matches){cards.forEach((n,i)=>n.style.transform=originals[i]);return}const rect=track.getBoundingClientRect();const progress=Math.max(0,Math.min(1,-rect.top/Math.max(1,rect.height-view.innerHeight)));cards.forEach((card,i)=>{const d=i-progress*(cards.length-1);card.style.transform='translateX('+d*Math.min(290,view.innerWidth*.28)+'px) translateY('+Math.min(240,d*d*8)+'px) rotate('+d*2.4+'deg)';card.style.zIndex=String(100-Math.round(Math.abs(d)*5))})});
 });
 let frame=0;
 const update=()=>{frame=0;scrollTasks.forEach(fn=>fn())};
 const schedule=()=>{if(!frame)frame=view.requestAnimationFrame(update)};
 on(view,'scroll',schedule);on(view,'resize',schedule);
 on(reduced,'change',()=>{motions.forEach(fn=>fn());schedule()});update();
 return ()=>{view.cancelAnimationFrame(frame);cleanups.forEach(fn=>fn())};
}
`

export const interactiveMotionCSS = `
[data-fp-nav-toggle] {display:none!important}
@media (max-width:50.625rem) {
 [data-fp-menu] [data-fp-nav-toggle] {display:block!important;z-index:20;border:1px solid currentColor;border-radius:.25rem;background:#1f1c19;color:#fff;padding:.5rem .75rem;cursor:pointer}
 [data-fp-menu] [data-fp-nav-links] {display:none!important}
 [data-fp-menu][data-fp-open] [data-fp-nav-links] {display:flex!important;position:fixed!important;inset:4.5rem 1rem auto!important;width:auto!important;flex-direction:column!important;gap:1rem!important;padding:1.5rem!important;background:#1f1c19!important;color:#fff!important;z-index:15}
}
[data-fp-slide]:not([data-fp-slide="0"]) {opacity:0}
[data-fp-slideshow] [data-fp-photo][aria-current="true"] {filter:brightness(1.5)}
[data-fp-ticker] {opacity:1!important;will-change:transform}
[data-fp-archive] {position:sticky!important;top:0!important;height:100svh!important}
[data-fp-scroll-color] {transition:background-color 300ms ease}
@media (prefers-reduced-motion:reduce) {
 [data-fp-word] {opacity:1!important}
 [data-fp-ticker] {transform:none!important;flex-wrap:wrap!important}
 [data-fp-archive-track] {height:auto!important}
 [data-fp-archive] {position:relative!important;height:auto!important;overflow:auto!important}
 [data-fp-archive] > div {display:flex!important;gap:1rem;min-height:0!important}
 [data-fp-archive] figure {position:relative!important;left:auto!important;top:auto!important;margin:0!important;transform:none!important;flex-shrink:0}
 [data-fp-scroll-color] {transition:none}
}
`
