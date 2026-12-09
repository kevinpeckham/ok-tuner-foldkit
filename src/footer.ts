// footer.ts: the three rows of small print under every page.
//
// What this file is. A view function with no state, like the pages under
// src/page: a plain function of `h`, not a component (see the header of
// src/header.ts). It is not a page: the root's view in src/main.ts draws it
// under whichever page is showing, so it is in every file the build writes,
// the 404 page included.
//
//   row 1   what kind of site this is
//   row 2   the copyright and license line, and links to the Privacy page,
//           the Built With page and the code
//   row 3   who built it, the version, and where the tuner came from
//
// The last two rows are patterned on the last two of Stem Shovel's footer.
//
// The element is a `<footer>` placed beside the `<main>`, not inside it.
// That placement is what makes it the page's "contentinfo" landmark, which a
// screen reader lists and can jump to. Inside `<main>` it would be an
// ordinary block (src/app.scene.test.ts, 'footer').
import { type Html } from 'effect/ui/html'

import { textLink } from './page/link'
import { AppRoute } from './route'
import {
  COPYRIGHT_HOLDER,
  COPYRIGHT_YEAR,
  GITHUB_URL,
  LICENSE_URL,
  LIGHTNING_JAR_URL,
  STEM_SHOVEL_URL,
  VERSION,
} from './site'

// The bar between the items of the third row. It is decoration, so
// `aria-hidden` keeps a screen reader from reading out "vertical line".
const separatorView = <M>(h: Html.H<M>) =>
  h.span.attr('aria-hidden', 'true').class('opacity-50').children('|')

// VIEW

// Each link's text is its accessible name, so the names in the tests are
// the words on the page. Two links stay inside the app:
// `AppRoute.Privacy.href()` and `AppRoute.BuiltWith.href()` give the paths
// `/privacy` and `/built-with`, and the Router changes page without a page
// load. The others go to other sites, which the Router leaves to the
// browser. Nothing on the links themselves says which kind they are
// (src/page/link.ts).
//
// The three rows sit one under another with an even gap, and the space at
// the sides is the page's own (src/layout.ts). The first row is a plain
// sentence. The page that backs its claim is the "Privacy" link in the row
// below: a link whose text names where it goes, which reads well on its own
// in a screen reader's list of links.
//
// `h.p(...)` and `h.span(...)` are the short form of `.children(...)`, for
// an element with children and no attributes. The lightning bolt is
// decoration too, and hidden the same way as the bar. `VERSION` comes from
// package.json (src/site.ts).
export const view = <M>(h: Html.H<M>) =>
  h.footer
    .class('border-t border-white/10 pt-8 pb-12 text-xs')
    .children(
      h.div
        .class('grid grid-cols-1 gap-6')
        .children(
          h.p(
            'This application is ad-free, open-source and privacy-respecting. Safe for all ages.',
          ),
          h.div
            .class('flex flex-wrap items-center gap-x-4 gap-y-2')
            .children(
              h.span(
                `© ${COPYRIGHT_YEAR} ${COPYRIGHT_HOLDER}. Open source under the `,
                textLink(h, LICENSE_URL, 'Apache 2.0 license'),
                '.',
              ),
              textLink(h, AppRoute.Privacy.href(), 'Privacy'),
              textLink(h, AppRoute.BuiltWith.href(), 'Built with Effect UI'),
              textLink(h, GITHUB_URL, 'GitHub'),
            ),
          h.div
            .class('flex flex-wrap items-center gap-x-2 gap-y-2')
            .children(
              h.span(
                'Built by ',
                h.span.attr('aria-hidden', 'true').children('⚡️ '),
                textLink(h, LIGHTNING_JAR_URL, 'Lightning Jar'),
              ),
              separatorView(h),
              h.span.class('font-mono').children(`v${VERSION}`),
              separatorView(h),
              h.span(
                'Ported from ',
                textLink(h, STEM_SHOVEL_URL, 'Stem Shovel'),
              ),
            ),
        ),
    )
