import { compile } from 'tailwindcss'

const standard: Record<string, string> = {
  display: 'block inline inline-block flex inline-flex grid inline-grid table contents flow-root',
  position: 'relative absolute fixed sticky static',
  'text-transform': 'uppercase lowercase capitalize',
  'object-fit': 'object-contain object-cover object-fill object-none object-scale-down',
  'align-items': 'items-center items-stretch items-baseline',
  'justify-content': 'justify-center justify-normal justify-stretch',
  'text-align': 'text-left text-center text-right text-justify text-start text-end',
  'white-space':
    'whitespace-nowrap whitespace-normal whitespace-pre whitespace-pre-wrap whitespace-pre-line',
  'pointer-events': 'pointer-events-none pointer-events-auto',
  'user-select': 'select-none select-text select-all select-auto',
  overflow: 'overflow-visible overflow-hidden overflow-auto overflow-clip overflow-scroll',
  cursor: 'cursor-pointer cursor-default cursor-grab cursor-auto cursor-text',
  'flex-direction': 'flex-row flex-row-reverse',
  'flex-wrap': 'flex-wrap flex-nowrap flex-wrap-reverse',
  visibility: 'visible',
  'font-style': 'italic',
}
const named: Record<string, string> = {
  'display:none': 'hidden',
  'visibility:hidden': 'invisible',
  'box-sizing:border-box': 'box-border',
  'box-sizing:content-box': 'box-content',
  'flex-direction:column': 'flex-col',
  'flex-direction:column-reverse': 'flex-col-reverse',
  'align-items:flex-start': 'items-start',
  'align-items:flex-end': 'items-end',
  'align-self:center': 'self-center',
  'align-self:stretch': 'self-stretch',
  'justify-content:flex-start': 'justify-start',
  'justify-content:flex-end': 'justify-end',
  'justify-content:space-between': 'justify-between',
  'justify-content:space-around': 'justify-around',
  'justify-content:space-evenly': 'justify-evenly',
  'flex:0 0 auto': 'flex-none',
  'flex:1 1 0%': 'flex-1',
  'flex:1 1 auto': 'flex-auto',
  'text-decoration:none': 'no-underline',
  'text-decoration:underline': 'underline',
  'text-transform:none': 'normal-case',
  'text-overflow:ellipsis': 'text-ellipsis',
  'height:min-content': 'h-min',
  'width:min-content': 'w-min',
  'width:max-content': 'w-max',
  'height:max-content': 'h-max',
  'height:fit-content': 'h-fit',
  'width:fit-content': 'w-fit',
  'align-content:center': 'content-center',
  'align-content:flex-start': 'content-start',
  'align-content:flex-end': 'content-end',
  'overflow-wrap:break-word': 'wrap-break-word',
  'word-break:break-all': 'break-all',
  'background-size:cover': 'bg-cover',
  'background-size:contain': 'bg-contain',
  'background-repeat:no-repeat': 'bg-no-repeat',
  'object-position:50% 50%': 'object-center',
  'background-position:50% 50%': 'bg-center',
  'height:100vh': 'h-screen',
  'min-height:100vh': 'min-h-screen',
  'width:100vw': 'w-screen',
  'aspect-ratio:1 / 1': 'aspect-square',
  'aspect-ratio:16 / 9': 'aspect-video',
  'color:#ffffff': 'text-white',
  'color:#000000': 'text-black',
  'background-color:#ffffff': 'bg-white',
  'background-color:#000000': 'bg-black',
  'background-color:transparent': 'bg-transparent',
}
for (const [prop, classes] of Object.entries(standard)) {
  for (const cls of classes.split(' '))
    named[
      prop +
        ':' +
        cls.replace(
          /^(?:object|items|justify|text|whitespace|pointer-events|select|overflow|cursor|flex)-/,
          '',
        )
    ] = cls
}
const sizes: Record<string, string> = {
  width: 'w',
  height: 'h',
  'min-height': 'min-h',
  'max-height': 'max-h',
  'min-width': 'min-w',
  'max-width': 'max-w',
  gap: 'gap',
  inset: 'inset',
  padding: 'p',
  margin: 'm',
  top: 'top',
  right: 'right',
  bottom: 'bottom',
  left: 'left',
}
const prefix: Record<string, string> = {
  ...sizes,
  'font-size': 'text',
  'line-height': 'leading',
  'letter-spacing': 'tracking',
  'border-radius': 'rounded',
  'font-weight': 'font',
  color: 'text',
  'background-color': 'bg',
  'z-index': 'z',
  opacity: 'opacity',
  'grid-template-columns': 'grid-cols',
  'grid-template-rows': 'grid-rows',
  'aspect-ratio': 'aspect',
  flex: 'flex',
}
function arbitrary(raw: string) {
  return raw.replace(/"/g, "'").replace(/,\s+/g, ',').replace(/_/g, '\\_').replace(/\s+/g, '_')
}

export function utility(key: string, raw: string): string | undefined {
  const [side, prop] = key.split(':')
  if (prop) {
    const cls = utility(prop, raw)
    return cls ? side + ':' + cls : undefined
  }
  if (key === 'align-items' || key === 'align-content' || key === 'justify-content')
    raw = raw.replace(/^flow-/, 'flex-')
  return single(key, raw)
}

function single(prop: string, raw: string) {
  if (prop === 'animation' && raw !== 'revert')
    return /[{};<>\n\r]|var\(|url\(/.test(raw)
      ? undefined
      : 'motion-safe:animate-[' + arbitrary(raw) + ']'
  if (
    !raw ||
    raw.length > 1600 ||
    /[{};<>\n\r]/.test(raw) ||
    /var\((?!--fp-image\d+\))|javascript:|expression\(/i.test(raw)
  )
    return
  let value = raw
    .replace(
      /rgb\((\d+), (\d+), (\d+)\)/g,
      (_, r, g, b) => '#' + [r, g, b].map((x) => Number(x).toString(16).padStart(2, '0')).join(''),
    )
    .replaceAll('rgba(0, 0, 0, 0)', 'transparent')
  const alias = named[prop + ':' + value]
  if (alias) return alias
  const size = sizes[prop]
  if (size) {
    if (value === '100%') return size + '-full'
    if (value === 'auto' && /^(w|h|inset|m|top|right|bottom|left)$/.test(size)) return size + '-auto'
    if (/^-?\d+px$/.test(value) && parseInt(value) % 2 === 0)
      return (value.startsWith('-') ? '-' : '') + size + '-' + Math.abs(parseInt(value) / 4)
    if ((prop === 'padding' || prop === 'margin') && /^\d+px \d+px$/.test(value)) {
      const [y, x] = value.split(' ').map(parseFloat)
      if (!(x % 2 || y % 2)) return size + 'x-' + x / 4 + ' ' + size + 'y-' + y / 4
    }
  }
  if (prop === 'font-weight' && /^(?:[1-9]00)$/.test(value))
    return (
      'font-' +
      ['', 'thin', 'extralight', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black'][
        Number(value) / 100
      ]
    )
  if (prop === 'opacity' && Number.isInteger(+value * 100)) return 'opacity-' + +value * 100
  if (prop === 'z-index' && /^\d+$/.test(value)) return 'z-' + value
  if (prop === 'border-radius' && value === '0px') return 'rounded-none'
  if (prop === 'border-radius' && value === '50%') return 'rounded-full'
  if (prop === 'font-family') return 'font-[family-name:' + arbitrary(value) + ']'
  // Encode SVG attribute quotes and spaces before Tailwind sees the URL.
  // This applies to masks and pseudo-elements as well as backgrounds.
  value = value.replace(
    /url\((['"])(data:image\/.*?)\1\)/g,
    (_, _quote, data: string) =>
      'url(' + data.replace(/[\s'"()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()) + ')',
  )
  const encoded = arbitrary(
    /^(font-size|line-height|border-radius|min-height|max-height|height|padding|margin|gap)$/.test(prop)
      ? value.replace(/(\d+(?:\.\d+)?)px/g, (px, n) =>
          +n >= 4 ? Number((+n / 16).toFixed(5)) + 'rem' : px,
        )
      : value,
  )
  if (prefix[prop] && !['normal', 'none', 'initial', 'inherit', 'revert'].includes(value))
    return prefix[prop] + '-[' + encoded + ']'
  return '[' + prop + ':' + encoded + ']'
}

export const tailwindSource = `@theme {
  --spacing: .25rem;
  --breakpoint-sm:640px;
  --breakpoint-md:768px;
  --breakpoint-lg:1024px;
  --breakpoint-xl:1280px;
  --breakpoint-2xl:1536px;
  --color-black: #000;
  --color-white: #fff;
  --font-weight-thin: 100;
  --font-weight-extralight: 200;
  --font-weight-light: 300;
  --font-weight-normal: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --font-weight-bold: 700;
  --font-weight-extrabold: 800;
  --font-weight-black: 900;
  --aspect-video: 16/9;
}
@tailwind utilities;
`
export async function tailwindCSS(used: Set<string>, source: string) {
  const compiler = await compile(source)
  return compiler.build([...used])
}

export const motionCSS = `@keyframes fp-rise {from {opacity:0;translate:0 18px}}
@keyframes fp-pop {from {opacity:0;scale:.93;rotate:-3deg}}
@keyframes fp-backdrop {from {opacity:0}to {opacity:1}}
@media screen and (prefers-reduced-motion:no-preference) {
  html[data-fp-motion] [data-fp-reveal]:not([data-fp-shown]) {opacity:0}
  [data-fp-reveal="rise"][data-fp-shown], [data-fp-reveal="pop"][data-fp-shown] {animation:fp-rise 780ms cubic-bezier(.22,1,.36,1) var(--fp-delay,0ms) backwards}
  [data-fp-reveal="pop"][data-fp-shown] {animation-name:fp-pop}
  [data-fp-shown="1"] {--fp-delay:75ms}
  [data-fp-shown="2"] {--fp-delay:150ms}
  [data-fp-shown="3"] {--fp-delay:225ms}
  [data-fp-shown="4"] {--fp-delay:300ms}
  [data-fp-shown="focus"] {animation:none!important}
}
`

export function effects(attrs: Record<string, string>) {
  const classes: string[] = []
  if ('data-fp-menu' in attrs) classes.push('group/menu')
  if ('data-fp-toggle' in attrs) classes.push('cursor-pointer')
  if ('data-export-track' in attrs) classes.push('[&>li[aria-hidden=true]]:hidden')
  const open = 'group-data-[fp-open]/menu:'
  switch (attrs['data-framer-name']) {
    case 'Menu Panel':
      classes.push(
        open + 'h-dvh!',
        open + 'overflow-y-auto!',
        'motion-safe:transition-[height]',
        'duration-[360ms]',
      )
      break
    case 'Menu Link':
    case 'Menu Footer':
      classes.push(open + 'opacity-100!', open + 'motion-safe:animate-[fp-rise_450ms_ease_backwards]')
      break
    case 'Book Button':
      classes.push('motion-safe:transition-transform', 'motion-safe:hover:-translate-y-[3px]')
      break
    case 'Scrolled Backdrop':
      classes.push(
        'motion-safe:supports-[animation-timeline:scroll()]:animate-[fp-backdrop_linear_both]',
        'motion-safe:[animation-timeline:scroll(root)]!',
        'motion-safe:[animation-range:0px_90px]!',
        'motion-reduce:opacity-100!',
        'not-supports-[animation-timeline:scroll()]:opacity-100!',
      )
      break
  }
  return classes
}
