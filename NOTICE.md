# Notice

SeekSmart is made of three kinds of material, and they are not all under the same terms.

## 1. Source code: AGPL-3.0-only

Everything in this repository that is not listed below is licensed under the GNU Affero General Public License, version 3 (see [LICENSE](LICENSE)). In short: you may use, study, modify and self-host it, and if you run a modified version as a network service you must offer its source to your users under the same licence.

Commercial licences on other terms are available from the maintainer. Contact seeksmartapp@gmail.com.

## 2. Catalogue dataset: CC BY-NC-SA 4.0

The researched tool catalogue in [`catalogue/`](catalogue/) and [`prisma/data/`](prisma/data/) (tool write-ups, pricing notes, best-for and not-for guidance, use-case fits, alternatives and the base seed content in `prisma/seed.ts`) is a database of editorial content, not code. It is licensed under Creative Commons Attribution-NonCommercial-ShareAlike 4.0 (see [prisma/data/LICENSE](prisma/data/LICENSE)). You may reuse and adapt it for non-commercial purposes with attribution to SeekSmart and under the same licence. Commercial use of the dataset requires permission from the maintainer.

## 3. Brand: all rights reserved

The SeekSmart name, logo and visual identity (including the files under `public/brand/`) are not covered by either licence above. You may not use them to present a modified or competing service as SeekSmart. Forks must use their own name and logo.

## Third-party marks and screenshots

Tool logos and homepage screenshots shown on seeksmart.in belong to their respective owners and are used nominatively to identify those products. They are **not distributed in this repository**. If you self-host, fetch logos with `scripts/fetch-logos.mjs` and capture screenshots with `scripts/capture-screenshots.mjs`, and make sure your own use complies with the owners' terms and applicable law.
