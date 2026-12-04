// header.ts: the site's header, drawn over every page. (Effect UI spike.)
import { type Html } from 'effect/ui/html'

import { tokens } from './page/link'
import { AppRoute } from './route'

const BRAND_CLASS = `
  rounded-sm
  font-mono
  font-[500]
  text-accent
  text-[18px]
  uppercase
  hover:text-white
  focus-visible:outline-2
  focus-visible:outline-offset-4
  focus-visible:outline-white`

// Returns the brand link's builder too, so the crash screen can add
// `target="_top"` to the same link.
export const brandLink = <M>(h: Html.H<M>) =>
  h.a
    .attr('href', AppRoute.Tuner.href())
    .class(...tokens(BRAND_CLASS))
    .children('OK Tuner')

export const view = <M>(h: Html.H<M>) =>
  h.header.class('mb-6 pt-8 lg:pt-12').children(brandLink(h))
