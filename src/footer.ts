// footer.ts: the site's footer, drawn under every page. (Effect UI spike.)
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

const separatorView = <M>(h: Html.H<M>) =>
  h.span.attr('aria-hidden', 'true').class('opacity-50').children('|')

// NOTE: the link still says "Built with Foldkit". The spike keeps every
// visible word as it is on `main`, so that the browser checks written for
// `main` run unchanged against the port. A real port changes this label and
// the page it leads to.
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
              textLink(h, AppRoute.BuiltWith.href(), 'Built with Foldkit'),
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
