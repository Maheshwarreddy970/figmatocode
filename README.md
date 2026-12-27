# Framer to code

Converts published Framer websites into editable React pages with Tailwind utilities and local assets.

Run npm install, npm run setup:browser and npm run dev. Use npm test, npm run typecheck and npm run build to check changes.

## Export structure

Next.js and template exports use the same page files and JSON schema.

```text
src/templates/petcare/classic/
  index.tsx
  About.tsx
  Services.tsx
  ServiceDetails.tsx
  master.json
pages/
  index.tsx
  services/wash.tsx
  _document.tsx
public/assets/petcare/classic/
package.json
```

Pages share one folder and one master.json. Each TSX file includes the layout, local decorative components, interaction handlers, entrance observer and compiled Tailwind styles. master.json contains every page's content, shared content, links and images. Repeated groups use object arrays and map calls. Passing a content prop overrides the imported JSON.

Next.js route files re-export the corresponding TSX file. Service detail URLs share ServiceDetails.tsx. Both downloads include the runnable project shell. Assets remain separate. There are no generated motion.js, decorations.jsx, seed.ts or standalone style files. This format replaces the former host-specific template contract. Existing hosts need to import these TSX files and supply the new JSON schema.

To run an export, use npm install and npm run dev. Production uses npm run build and npm start. After adding new Tailwind classes, compile those utilities in your host or update the embedded stylesheet. Existing exported classes are already compiled.

The desktop tree provides the structure. Matching narrower variants supply responsive styling. Published entrance metadata is retained where available. Some spring and scroll effects use approximations. Forms require an application submission handler.

The preview uses local assets and disables page-provided scripts. Folder export refuses to overwrite existing template, asset, route or configuration files. Save a new export to an empty directory.
