# Frameport

Frameport converts a published Framer page into editable Next.js pages with Tailwind CSS. It also accepts custom domains and Framer Marketplace listings with public preview links. Use it for sites, templates, fonts and assets you own or have permission to export.

## Run locally

Install Node.js 22.19 or newer and npm. From this folder, run the following commands.

```sh
npm ci
npm run setup:browser
npm run dev
```

The converter uses headless Chromium. You can skip the browser download if Chromium is installed at /usr/bin/chromium or /usr/bin/google-chrome, or set CHROMIUM_PATH to its executable. Only the converter needs the browser.

Open [localhost:3000](http://localhost:3000). Try the sample URL or paste a published Framer URL. Choose **Next.js + Tailwind** for a standalone app or **Template folder** for an existing builder. Choose **Entire site** (the default) or **Single page**, then select **Convert**. Inspect the desktop or mobile preview, copy individual files under **Code**, or select **Download ZIP**.

The last 10 successful URLs and their settings are kept in this browser’s local storage. You can clear them from **History**. The server processes conversions in memory. It requires no Framer credentials or database.

Both export formats use one responsive component tree. The widest sampled layout determines content and structure. Matching phone and tablet layers supply spacing, sizing and other responsive styles. Content unique to a smaller variant is omitted. Recognized menu buttons remain available on small screens. Check mobile navigation and any intentional mobile-only content before publishing.

## Production

```sh
npm run typecheck
npm test
npm run build
npm start
```

Deploy as a Next.js app with a Node server and Chromium with its system libraries. Use an isolated worker for the browser process when running a public deployment. The converter needs outbound HTTPS and DNS, and its POST route streams newline-delimited JSON. Allow 300 seconds for a request and configure the reverse proxy for large streamed responses.

## Template folder

Use this option for an existing Next.js project with the page editor, Tailwind and template registry. The defaults are industry `petcare` and template `classic`. Choose **Save folder** and select the project root, or extract the ZIP there. Direct saves check for existing template and asset directories before writing. Choose a new name when keeping an older export.

For a site with a home page, services list and a full groom service, the generated files follow this structure.

```text
src/templates/petcare/classic/
  home.tsx
  services.tsx
  services/full-groom.tsx
  full-groom.tsx
  motion.ts
  styles.ts
  seed.ts
public/assets/petcare/classic/
  …
```

Run `node scripts/templates.mjs` from the host project root to regenerate its registry. The scanner reads only the top-level TSX files. For a nested service the top-level `full-groom.tsx` re-exports the implementation in `services/full-groom.tsx`. Its seed key is `full-groom` and the public page path is `/full-groom`. If a slug is taken, the exporter includes the parent name or a numeric suffix. The editor and public links share the same mapping. The host supplies navigation and the footer.

Edit the named `seed` in `seed.ts`. The home hero heading is `seed.pages.home.sections.hero.fields.heading`. Plain animated words share a field. Separately colored heading runs have editable accent fields. Repeated card titles retain separate fields. Keys use lowercase hyphenated names. Sections support the host's visibility, ordering, duplicates, custom blocks and style overrides.

The host validates image overrides as HTTPS URLs. A blank image input uses the bundled local file in the TSX component. Fields ending in `-image`, `-link` or `-color` select the corresponding editor control. Phone numbers and email addresses use text inputs. Cross-page fragments stay attached to the original destination until the page link changes.

The host provides these modules and scans the template directory for Tailwind classes.

- `@/lib/model` exports `PageData`, `SectionData`, `RenderProps`, `sectionOrder`, `sectionKind`, `visible` and `siteLink`. Pass the resolved paths of enabled pages through `links`, including service detail pages.
- `@/components/blocks` exports `Block` and `isBlock`.
- `@/lib/utils` exports `cn` to merge classes with style overrides.

Keep the shared `motion.ts` beside the pages. When present, `styles.ts` shares fonts and keyframes. The React 19 callback ref observes the document containing the template, including the editor iframe. It handles newly inserted sections and respects reduced motion. Content stays visible when JavaScript or observers are unavailable. Connect forms, custom menus and other interactive controls in the host.

## Standalone Next.js projects

- **Next.js** uses the Pages Router, with one editable JSX file per page. Run `npm install` and `npm run dev` inside the extracted project. Run `npm run build` and `npm start` to serve a production build.
- Every page imports the same `content/index.json`. Use `pages.home.sections.hero` for the homepage hero. An About page at /about uses `pages.about.sections`. Paths such as /shop/item use `pages["shop/item"]`. The converter uses source layer names, landmarks, IDs and headings to infer section boundaries. Unassigned text goes under `other`. Header, navigation, credits, footer and repeated fixed overlays go under `shared`.
- Each named section includes its measured width × height in CSS pixels. The converter measures the local output with motion disabled at 1440 × 900 for desktop and 390 × 844 for mobile. These are reference sizes at export time. Edit the Tailwind utilities to adjust layout.
- `links` contains unique navigation, canonical and alternate destinations, including fragments. `images` contains local photo paths from image elements. The read-only `linkIds` and `imageIds` in each section identify array positions, starting at zero. Replace URLs and text in place and rebuild. Icons, masks, alt text, accessibility attributes and fonts stay outside the catalog. The serializer groups long arrays to stay within 4,000 lines without dropping entries.
- Each page has one React component with inline sections. Matching sibling cards use inline lists when that shortens the JSX. Static inline SVGs become reusable images under `public/assets`. The exporter keeps text, animations and document-linked SVGs inline when they need access to the page.
- The project includes Tailwind v4 classes directly on the elements. The exporter resolves the CSS cascade and custom properties in an offline browser with page scripts disabled. It samples up to ten width breakpoints. It emits standard utilities where possible and arbitrary Tailwind values for exact dimensions, colors and effects. Font registrations and shared keyframes are included in the Tailwind input. Page-specific effects and conflicting keyframes stay in the page. After adding utilities, run `npm install` and `npm run styles` in the export.
- The converter reads published default entrance offsets, opacity, scale, rotation, delays and easing. Spring curves and scroll effects are approximations. Headings, cards and images without metadata may receive a fallback reveal. Nearby elements stagger by 75 ms. Remove `data-fp-reveal` from an element to skip its entrance. The local `motion.js` uses IntersectionObserver for timing and eases vertical wheel scrolling. Touch and keyboard scrolling stay native. Reduced motion disables these effects, and content stays visible with scripting disabled.
- Interactive states, pseudo-elements, continuously scaling values, container queries and breakpoints outside the sampled range may need adjustments. Verify at your target viewport sizes.
- The converter saves media to `public/assets` before packaging, with limits of 400 downloads, 16 MB per file and 64 MB total. Unsupported or unavailable assets are represented by local placeholders and listed in the project README. External hyperlinks remain usable. No remote media fallback is added.

## Scope and limits

The converter reads published markup. It cannot open editor projects, gated pages or sites that block the request. The export is a snapshot. It removes scripts, embeds and event handlers, restores common entrance states, and supplies local controls for recognized slide carousels. Custom animations, menus, form submissions, analytics and CMS updates may need manual implementation. Verify the exported site before switching domains.

Entire site mode discovers up to 24 pages on the starting origin via links and sitemap entries. It follows four redirects at most per request. Page HTML is limited to 6 MB, other source files to 2 MB each, and total input to 18 MB. Links to pages on the same origin use local paths. Add routes for any pages outside the selected export.

## Implementation

- `app/api/convert/route.ts` validates input, limits concurrent requests per process and streams conversion events to the client.
- `lib/network.ts` checks public destinations, handles redirects, bounds response sizes and applies timeouts. Direct connections check DNS records at connection time. If configured, the outbound proxy must also reject private destinations at connection time. Apply network egress controls and per-client rate limiting before offering a public service.
- `lib/discover.ts`, `lib/markup.ts`, `lib/content.ts`, `lib/sections.ts`, `lib/measure.ts`, `lib/components.ts`, `lib/vectors.ts`, `lib/layout.ts`, `lib/utilities.ts` and `lib/generate.ts` implement discovery, HTML cleanup, CSS translation and project generation.
- `lib/responsive.ts` matches variant layers before section detection and asset collection. `lib/compact.ts` folds redundant text and image wrappers before either exporter creates components.
- `lib/template-paths.ts`, `lib/template-model.ts` and `lib/template.ts` generate safe filenames, the typed seed and editable TSX components.
- `app/results.tsx` displays an isolated preview. Its script policy permits only the local motion helper using a random nonce. `lib/assets.ts` assigns paths, `lib/media.ts` bundles files on the server and `lib/archive.ts` generates the ZIP in the browser.
- The tests in `tests/` exercise Next.js generation, content sharing, animation timing and asset handling using local fixtures, without network access.

Treat downloaded projects as third-party code. Review their contents and external resource URLs before deployment.
#   f i g m a t o c o d e  
 