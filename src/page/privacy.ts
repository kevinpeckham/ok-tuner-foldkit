// page/privacy.ts: the Privacy page, at `/privacy`.
//
// What this file is. One page of the app: what the site does with data, in
// plain words. The footer on every page links to it (src/footer.ts).
// Like the other text pages it is static: content as data, then a view
// that lays it out.
//
// NOTE: this page makes promises, so it has to stay true. It describes
// five things the code does: the microphone (src/microphone.ts), what is
// saved on the device (the preferences, src/preferences.ts, and the
// site's own files, which the service worker keeps: src/worker/), error
// reports (src/sentry.ts), and visitor counts and page-speed measurements
// (both src/analytics.ts). A change to any of them that alters what leaves
// the browser, or what is saved in it, must change this page in the same
// commit (AGENTS.md, "Privacy"). What it says of Vercel's counting and measuring comes from
// Vercel's documentation, linked below from each section, with two things
// read from the Speed Insights script itself because the documentation
// leaves them out: that each measurement says how the page was opened, and
// that no cookie is set (FINDINGS.md, "What the Speed Insights script
// does, read from the script"). The same reading showed that one request
// can hold the measurements of several pages, so the sentence about
// following a visit is given as Vercel's account, not as ours.
import { Array } from 'effect'
import { type Html } from 'effect/ui/html'

import { AppRoute } from '../route'
import { GITHUB_URL } from '../site'
import { pageHeading, textLink } from './link'

// A part of a paragraph: plain text, or a link. A paragraph is a list of
// these, which is how a link sits inside a sentence while the content
// stays data.
type Part = string | Readonly<{ label: string; url: string }>

// A titled section of one or more paragraphs.
type Section = Readonly<{
  title: string
  paragraphs: ReadonlyArray<ReadonlyArray<Part>>
}>

const SECTIONS: ReadonlyArray<Section> = [
  {
    title: 'Your Microphone',
    paragraphs: [
      [
        'The tuner listens only while it is switched on, and only the On / Off button switches it on. The sound is analysed in your browser, on your device. It is never recorded and never sent anywhere.',
      ],
    ],
  },
  {
    title: 'What is Saved on Your Device',
    paragraphs: [
      [
        'Your chosen tuning and reference pitch are saved in your browser, so they are there next time. They stay on your device. The site sets no cookies.',
      ],
      // Since 0.16.0: the files the service worker keeps (src/worker/
      // kept.ts has the list). They are the build's own output, the same
      // bytes for everyone, and nothing a visitor does is ever written
      // into them. Clearing a site's data in a browser removes its
      // caches, its service worker and its `localStorage` together, hence
      // the last clause. If the worker is ever retired (AGENTS.md,
      // "Offline"), this paragraph goes.
      [
        'The site’s own pages and files are kept on your device too, so that the tuner opens without a connection. They are the same for every visitor and hold nothing about you. Clearing this site’s data in your browser removes them, and your saved tuning with them.',
      ],
      // Since 0.18.0: Effect UI's Router scrolls a new page to its top and
      // puts a page reached by Back or Forward where it was left. To do the
      // second after a reload too, it keeps each page's scroll position in
      // the tab's session storage, under the key `effect/ui/scroll`: a
      // random key and two numbers for each of the last 50 pages. A browser
      // empties session storage when the tab is closed. If the Router's
      // scrolling is ever switched off (`scroll: false` in src/entry.ts),
      // this paragraph goes.
      [
        'So that Back returns you to the place you left, your browser also remembers how far down each page you had scrolled. It forgets when you close the tab.',
      ],
    ],
  },
  {
    title: 'Error Reports',
    paragraphs: [
      [
        'If something goes wrong, the site sends an error report to ',
        { label: 'Sentry', url: 'https://sentry.io' },
        ' so that it can be fixed. A report holds the error, the address of the page, the type of browser, its language and time zone, and the clicks and console messages just before the error.',
      ],
      [
        'Sentry works out an approximate location, a country and sometimes a city, from the connection, and does not store your IP address. A visit where nothing goes wrong sends no report.',
      ],
    ],
  },
  {
    title: 'Visitor Counts',
    paragraphs: [
      [
        'The site counts visits with ',
        {
          label: 'Vercel Web Analytics',
          url: 'https://vercel.com/docs/analytics/privacy-policy',
        },
        ', which is run by the company that hosts it and served from this site’s own address. Each page view records the page, the site you came from, the time, an approximate location, and the kind of device, operating system and browser.',
      ],
      [
        'It uses no cookies. Visitors are told apart by a short-lived code made from the request, which is discarded after 24 hours, so a visit cannot be tied to you or followed from day to day or site to site. The figures are only ever used as totals.',
      ],
    ],
  },
  {
    title: 'Page Speed',
    paragraphs: [
      [
        'The site measures how quickly its pages load and respond with ',
        {
          label: 'Vercel Speed Insights',
          url: 'https://vercel.com/docs/speed-insights/privacy-policy',
        },
        ', which is run by the company that hosts the site and served from this site’s own address. Each measurement records the page’s address, how the page was opened, the timing itself and the part of the page it came from, the speed of your connection, the time, the country, and the kind of device, operating system and browser.',
      ],
      [
        'It sets no cookies. By Vercel’s account a measurement is not tied to you or to an IP address, and nothing is kept that would let a visit be followed from page to page.',
      ],
    ],
  },
  {
    title: 'What There is Not',
    paragraphs: [
      [
        'No adverts and no advertising trackers. No accounts, and nothing asked of you, whatever your age. Nothing is sold, and nothing is shared beyond the two companies named above, Sentry and Vercel.',
      ],
    ],
  },
  {
    title: 'Check it Yourself',
    paragraphs: [
      [
        'The site is open source. Everything on this page can be checked against the code on ',
        { label: 'GitHub', url: GITHUB_URL },
        '.',
      ],
    ],
  },
]

// VIEW

// One part of a paragraph. A string is returned as it is and becomes text.
// A link becomes an `<a>`. A child may be either.
const partView = <M>(h: Html.H<M>, part: Part) =>
  typeof part === 'string' ? part : textLink(h, part.url, part.label)

// One section: its title, then its paragraphs, each a run of parts.
const sectionView = <M>(h: Html.H<M>, section: Section) =>
  h.section.class('mt-8').children(
    h.h2.class('font-semibold text-slate-50').children(section.title),
    Array.map(section.paragraphs, parts =>
      h.p
        .class('mt-3 leading-relaxed text-slate-200')
        .children(Array.map(parts, part => partView(h, part))),
    ),
  )

// The page: the heading that names it (`pageHeading`, src/page/link.ts,
// where focus moves when the page appears), an opening paragraph, the
// sections, and a link back to the tuner.
export const view = <M>(h: Html.H<M>) =>
  h.div.class('max-w-prose').children(
    pageHeading(h, 'privacy')
      .class('mt-8 font-semibold text-slate-50 outline-none')
      .children('Privacy'),
    h.p
      .class('mt-3 leading-relaxed text-slate-200')
      .children(
        'OK Tuner is ad-free and open source, and it is built to know as little about you as it can. This page says what it does with data.',
      ),
    Array.map(SECTIONS, section => sectionView(h, section)),
    h.p
      .class('mt-8')
      .children(textLink(h, AppRoute.Tuner.href(), 'Back to the Tuner')),
  )
