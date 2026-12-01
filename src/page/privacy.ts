// page/privacy.ts: the Privacy page, at `/privacy`.
//
// What this file is. One page of the app: what the site does with data, in
// plain words. The first row of the footer links to it (src/footer.ts).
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
import { type Html, type HtmlBuilder } from 'foldkit/html'

import { type Message } from '../main'
import { tunerRouter } from '../route'
import { GITHUB_URL } from '../site'
import { pageHeadingAttributes, textLink } from './link'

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

// One part of a paragraph. A string is returned as it is and becomes a text
// node. A link becomes an `<a>`. The return type says a child may be
// either.
const partView = (part: Part, h: HtmlBuilder<Message>): Html | string =>
  typeof part === 'string' ? part : textLink(part.url, part.label, h)

const sectionView = (section: Section, h: HtmlBuilder<Message>): Html =>
  h.section(
    [h.Class('mt-8')],
    [
      h.h2([h.Class('font-semibold text-slate-50')], [section.title]),
      ...Array.map(section.paragraphs, parts =>
        h.p(
          [h.Class('mt-3 leading-relaxed text-slate-200')],
          Array.map(parts, part => partView(part, h)),
        ),
      ),
    ],
  )

/** The Privacy page. */
export const view = (h: HtmlBuilder<Message>): Html =>
  h.div(
    [h.Class('max-w-prose')],
    [
      // The heading that names this page: focus moves here when the page
      // appears (src/page/link.ts, `pageHeadingAttributes`).
      h.h1(
        [
          ...pageHeadingAttributes(h),
          h.Class('mt-8 font-semibold text-slate-50 outline-none'),
        ],
        ['Privacy'],
      ),
      h.p(
        [h.Class('mt-3 leading-relaxed text-slate-200')],
        [
          'OK Tuner is ad-free and open source, and it is built to know as little about you as it can. This page says what it does with data.',
        ],
      ),
      ...Array.map(SECTIONS, section => sectionView(section, h)),
      h.p([h.Class('mt-8')], [textLink(tunerRouter(), 'Back to the Tuner', h)]),
    ],
  )
