// site.test.ts: the files and settings that sit outside the app but have to
// agree with it: robots.txt, sitemap.xml, vercel.json, and the web app
// manifest with its icons.
//
// None of them is TypeScript, so nothing checks them against the code
// unless a test does. Vite can import a file as text (`?raw`) and a JSON
// file as data, and Vitest does the same, so each is read here and held to
// what the app says: the pages it has, the address it lives at, its name
// and its colours.
import { Schema } from 'effect'
import { describe, expect, test } from 'vitest'

import manifestText from '../public/manifest.webmanifest?raw'
import robots from '../public/robots.txt?raw'
import sitemap from '../public/sitemap.xml?raw'
import vercelConfig from '../vercel.json'
import { NOT_FOUND_PATH, pagePaths } from './pages'
import { INDEX_HTML as DOCUMENT_HEAD } from './render.testing'
import { AppRoute } from './route'
import { SENTRY_DSN } from './sentry'
import { MANIFEST_PATH, SITE_NAME, SITE_ORIGIN, THEME_COLOR } from './site'
import styles from './styles.css?raw'
import { pageDescription } from './view'
import { WORKER_PATH } from './worker/kept'

describe('sitemap.xml', () => {
  // The guard against a page being added to the app and not to the
  // sitemap, or taken out of one and not the other.
  test('lists every page of the site, and nothing else', () => {
    const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
      match => match[1],
    )

    expect(listed).toEqual(pagePaths.map(path => `${SITE_ORIGIN}${path}`))
  })
})

describe('robots.txt', () => {
  test('lets every crawler in and says where the sitemap is', () => {
    expect(robots).toContain('User-agent: *')
    expect(robots).toContain('Allow: /')
    expect(robots).not.toMatch(/^Disallow: \/$/m)
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`)
  })
})

// The headers Vercel adds to a response. A rule is a pattern for the
// address (`source`), optional conditions (`has`, `missing`), and the
// headers to add. Every rule whose pattern and conditions fit a request is
// applied, not only the first, so a response can carry headers from several
// rules.
describe('vercel.json headers', () => {
  const rules = vercelConfig.headers
  const headersOf = (rule: (typeof rules)[number]) =>
    Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]))

  // The pattern that fits every address of the site.
  const EVERY_ADDRESS = '/(.*)'

  // The rule that applies to every address on every host: the pattern above
  // and no condition. The security headers live in it. A rule with a
  // narrower pattern, such as the one for `/assets/`, is not it, and neither
  // is the `noindex` rule, which has the same pattern and a condition.
  const everywhere = rules.find(
    rule => rule.source === EVERY_ADDRESS && rule.missing === undefined,
  )

  // The live site is public. The same build also answers at Vercel's own
  // addresses, and those copies should stay out of search results. So the
  // "do not index" header is added whenever the host is NOT the live one:
  // `missing` is Vercel's word for "this condition does not hold".
  test('only hosts other than the live one are marked noindex', () => {
    const noindex = rules.filter(
      rule => headersOf(rule)['X-Robots-Tag'] === 'noindex',
    )

    expect(noindex).toHaveLength(1)
    expect(noindex[0]?.missing).toEqual([
      { type: 'host', value: new URL(SITE_ORIGIN).host },
    ])
  })

  // The Content Security Policy tells the browser what the page may load
  // and where it may send things. This pins the parts that matter: scripts
  // from the site only and never from text, and network requests to the
  // site and to Sentry's address for this project, taken from the DSN.
  test('the content security policy allows the site, Sentry, and nothing else to run', () => {
    const policy =
      everywhere === undefined
        ? ''
        : (headersOf(everywhere)['Content-Security-Policy'] ?? '')
    const directive = (name: string) =>
      policy
        .split(';')
        .map(part => part.trim())
        .find(part => part.startsWith(`${name} `)) ?? ''

    expect(directive('default-src')).toBe("default-src 'self'")
    expect(directive('script-src')).toBe("script-src 'self'")
    expect(directive('connect-src')).toBe(
      `connect-src 'self' ${new URL(SENTRY_DSN).origin}`,
    )
    // Stylesheets from the site only. The one allowance is for `style`
    // attributes on elements, which the tuner's needle and Foldkit's
    // components set: without it the page broke in a browser.
    expect(directive('style-src')).toBe("style-src 'self'")
    expect(directive('style-src-attr')).toBe("style-src-attr 'unsafe-inline'")
    expect(directive('object-src')).toBe("object-src 'none'")
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'")
    expect(policy).not.toContain('unsafe-eval')
    // The service worker (src/worker/) is a script too, and what may be
    // loaded as one is said by `worker-src`. The policy has no such
    // directive, and none called `child-src`, so the browser falls back
    // to `script-src`: the site only (MDN, `worker-src`). Adding either
    // directive would take the worker out from under `script-src`, so
    // their absence is pinned.
    expect(directive('worker-src')).toBe('')
    expect(directive('child-src')).toBe('')
  })

  test('the other security headers are set everywhere', () => {
    const headers = everywhere === undefined ? {} : headersOf(everywhere)

    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['Permissions-Policy']).toContain('microphone=(self)')
  })

  // The build gives the script and the stylesheet a name that holds a hash
  // of their contents (such as `/assets/app-Kfsgk4KN.css`), so a file with a
  // given name never changes, and a browser may keep it without asking
  // again: `max-age` is a year in seconds, and `immutable` says the file
  // will not change in that time. A page is the opposite. Its address stays
  // the same while a deploy can change its contents, and it is the page
  // that names the current script. So exactly one rule sets `Cache-Control`,
  // and only for `/assets/`: every other address keeps Vercel's default,
  // which has the browser check with the server on each visit.
  test('only the files under /assets/ are cached for a year, and no page is', () => {
    const caching = rules.filter(
      rule => headersOf(rule)['Cache-Control'] !== undefined,
    )

    expect(caching.map(rule => rule.source)).toEqual(['/assets/(.*)'])
    expect(caching.map(rule => rule.missing)).toEqual([undefined])
    expect(caching.map(rule => headersOf(rule)['Cache-Control'])).toEqual([
      'public, max-age=31536000, immutable',
    ])

    // No page of the app lives under that pattern. Vercel reads `source`
    // with a pattern syntax of its own. For this pattern it means the same
    // as the regular expression built here.
    const cached = caching.map(rule => new RegExp(`^${rule.source}$`))
    const pageAddresses = [...pagePaths, NOT_FOUND_PATH, '/404.html']

    expect(
      pageAddresses.filter(path => cached.some(pattern => pattern.test(path))),
    ).toEqual([])
  })

  // The service worker's file, `/sw.js`, has a fixed name and changes
  // with every deploy, and a browser finds a new version of the site's
  // worker only by fetching that file again. So it must never fall under
  // the year-long rule. It is a file at the top level, which no caching
  // rule fits, and so gets Vercel's default, `public, max-age=0,
  // must-revalidate`: checked with the server every time. (The page also
  // registers it with `updateViaCache: 'none'`, which has the browser
  // skip its HTTP cache for this file whatever the header says:
  // src/offline.ts.)
  //
  // The top level matters a second time: a worker may control only the
  // pages in its own folder and below.
  test('the service worker’s file is at the top level, and no rule caches it', () => {
    const fitsWorker = (rule: (typeof rules)[number]) =>
      new RegExp(`^${rule.source}$`).test(WORKER_PATH)

    expect(WORKER_PATH.lastIndexOf('/')).toBe(0)
    expect(
      rules
        .filter(fitsWorker)
        .filter(rule => headersOf(rule)['Cache-Control'] !== undefined),
    ).toEqual([])
  })

  // A worker is not under the policy of the page that registered it. Its
  // own policy is whatever header came with its own file (MDN,
  // `Content-Security-Policy`, "CSP in workers"). The rule that carries
  // the policy fits every address, the worker's included, so the
  // worker's requests are held to `connect-src` like the page's.
  test('the content security policy is sent with the service worker’s file too', () => {
    expect(
      everywhere !== undefined &&
        new RegExp(`^${everywhere.source}$`).test(WORKER_PATH),
    ).toBe(true)
  })
})

// Each page is written as a folder holding an `index.html`, and Vercel also
// answers at that file's own address. The app has no route for a path that
// ends in `index.html`, so it showed the page and then replaced it with
// "Page not found". The redirects send those addresses to the real ones
// before any file is served.
describe('vercel.json redirects', () => {
  test('an address ending in index.html goes to the page itself, for good', () => {
    expect(vercelConfig.redirects).toEqual([
      { source: '/index.html', destination: '/', permanent: true },
      {
        source: '/:path+/index.html',
        destination: '/:path+',
        permanent: true,
      },
    ])
  })
})

// THE WEB APP MANIFEST
//
// public/manifest.webmanifest is what makes the site installable: a JSON
// file that tells a phone the app's name, where it starts, how it opens
// and which pictures stand for it. A browser reads it from the address in
// the page's `<link rel="manifest">`. It is a static file, so every fact
// in it is written a second time, and each test below holds one of them to
// the place the app says it first.

// The file is JSON with an extension TypeScript does not know, so it is
// imported as text and decoded here. `Schema.decodeUnknownSync` checks the
// parsed value against the shape and throws, naming the field, if the file
// is not what these tests expect. The Schema lists every member the file
// has, and `onExcessProperty: 'error'` makes a member it does not list a
// failure too: adding one to the file means deciding here what holds it.
const ManifestIcon = Schema.Struct({
  src: Schema.String,
  sizes: Schema.String,
  type: Schema.String,
  purpose: Schema.Literals(['any', 'maskable']),
})
const Manifest = Schema.Struct({
  name: Schema.String,
  short_name: Schema.String,
  description: Schema.String,
  id: Schema.String,
  start_url: Schema.String,
  scope: Schema.String,
  display: Schema.String,
  theme_color: Schema.String,
  background_color: Schema.String,
  icons: Schema.Array(ManifestIcon),
})
const manifest = Schema.decodeUnknownSync(Manifest)(JSON.parse(manifestText), {
  onExcessProperty: 'error',
})

// Every PNG in public/, as Vite sees the folder. `import.meta.glob` is
// Vite's way to import every file a pattern fits: here eagerly, and with
// `?inline`, which gives each file as a `data:` address holding its bytes
// in base64. That is how a test with no file system reads a picture.
const publicPngs: Record<string, string> = import.meta.glob('../public/*.png', {
  eager: true,
  query: '?inline',
  import: 'default',
})

// The size a PNG file says it is. The file starts with eight bytes of
// signature and eight that open its first chunk, and then come the width
// and the height as four bytes each, most significant first. The byte
// after the bit depth is the colour type: 6 has transparency, 2 has none.
const pngOf = (address: string) => {
  const bytes = Uint8Array.from(atob(address.split(',')[1] ?? ''), character =>
    character.charCodeAt(0),
  )
  const view = new DataView(bytes.buffer)

  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
    hasTransparency: view.getUint8(25) === 6,
  }
}

// OKLCH TO SRGB
//
// The page's ground is written in the stylesheet as an `oklch()` colour,
// and a manifest and a `theme-color` tag take a hex colour, so the same
// colour is written twice in two notations. This is the conversion, by the
// steps of the CSS Color 4 specification: OKLCH to OKLab (the hue is an
// angle), OKLab to linear sRGB (two matrices, with a cube between), then
// the sRGB transfer curve, and each channel clipped to what sRGB can hold
// and rounded to a byte. Chrome paints the same bytes: a canvas filled
// with `oklch(0.115 0.048 259.91)` reads back 0, 4, 22.
const oklchToHex = (lightness: number, chroma: number, hue: number): string => {
  const a = chroma * Math.cos((hue * Math.PI) / 180)
  const b = chroma * Math.sin((hue * Math.PI) / 180)
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ]
  const toByte = (channel: number): number => {
    const curved =
      channel <= 0.0031308
        ? 12.92 * channel
        : 1.055 * channel ** (1 / 2.4) - 0.055

    return Math.round(Math.min(1, Math.max(0, curved)) * 255)
  }

  return `#${linear.map(channel => toByte(channel).toString(16).padStart(2, '0')).join('')}`
}

describe('manifest.webmanifest', () => {
  // The name under the tile, and in the browser's install prompt.
  // `short_name` is what a phone uses when the name is too long for the
  // space, so it has to fit: the guidance is twelve characters or fewer.
  test('is named as the site is', () => {
    expect(manifest.name).toBe(SITE_NAME)
    expect(manifest.short_name).toBe(SITE_NAME)
    expect(manifest.short_name.length).toBeLessThanOrEqual(12)
  })

  // The sentence Chrome may show in its install prompt is the home page's
  // own: the one under the tuner and in a search result.
  test('describes the app in the home page’s own sentence', () => {
    expect(manifest.description).toBe(pageDescription(AppRoute.Tuner()))
  })

  // An installed app opens at the tuner, `/`, and every page of the site
  // is inside it (`scope`). `id` is what a browser knows the app by: kept
  // equal to the start address, and never changed, or a phone would take
  // an update for another app.
  test('starts at the tuner, and covers the whole site', () => {
    expect(manifest.start_url).toBe(AppRoute.Tuner.href())
    expect(manifest.id).toBe(manifest.start_url)
    expect(manifest.scope).toBe('/')
    expect(pagePaths.every(path => path.startsWith(manifest.scope))).toBe(true)
  })

  // `standalone` is a window of its own with no address bar. It is one of
  // the values Chrome asks for before it offers to install, and the only
  // one iOS supports.
  test('opens in a window of its own', () => {
    expect(manifest.display).toBe('standalone')
  })

  // The two colours a phone paints before and around the page: the bar
  // over an installed app, and the screen shown while it opens. Both are
  // the page's ground, so nothing flashes.
  test('takes its two colours from the page’s ground', () => {
    expect(manifest.theme_color).toBe(THEME_COLOR)
    expect(manifest.background_color).toBe(THEME_COLOR)
  })

  // The page's ground is `--color-oxford-dark` in the stylesheet. This
  // reads that line, converts it and compares, so a change of the colour
  // there fails here until `THEME_COLOR`, the manifest and the head
  // follow.
  test('and that colour is the stylesheet’s, converted from oklch', () => {
    const ground =
      /--color-oxford-dark:\s*oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/.exec(styles)

    expect(ground).not.toBeNull()
    expect(
      oklchToHex(Number(ground?.[1]), Number(ground?.[2]), Number(ground?.[3])),
    ).toBe(THEME_COLOR)
  })

  // The conversion itself, on colours whose answers are known: black,
  // white, and sRGB's own red, whose OKLCH coordinates are in the
  // specification.
  test('the conversion gives the known answers', () => {
    expect(oklchToHex(0, 0, 0)).toBe('#000000')
    expect(oklchToHex(1, 0, 0)).toBe('#ffffff')
    expect(oklchToHex(0.627955, 0.257683, 29.2339)).toBe('#ff0000')
  })

  // Chrome will not offer to install a site unless the manifest has a 192
  // pixel and a 512 pixel icon. The third is for Android, which cuts a
  // tile's icon to a shape of its own: `maskable` says this picture has a
  // solid ground to every edge and can be cut.
  test('lists a 192 and a 512 pixel icon, and a maskable one', () => {
    expect(
      manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`),
    ).toEqual(['192x192 any', '512x512 any', '512x512 maskable'])
    expect(manifest.icons.map(({ type }) => type)).toEqual([
      'image/png',
      'image/png',
      'image/png',
    ])
  })

  // Each icon is a file in public/, which Vite serves from the site's
  // root, and each is the size the manifest says: a browser that finds
  // another size may refuse the icon.
  test('each icon is a file in public/, of the size it claims', () => {
    const listed = manifest.icons.map(({ src, sizes }) => {
      const address = publicPngs[`../public${src}`]

      return {
        src,
        sizes,
        actual:
          address === undefined
            ? 'no such file'
            : `${pngOf(address).width}x${pngOf(address).height}`,
      }
    })

    expect(listed.map(({ actual }) => actual)).toEqual(
      listed.map(({ sizes }) => sizes),
    )
  })

  // A maskable icon must have no transparent corners: Android would show
  // whatever it puts behind them. The others are the favicon's disc, with
  // corners that are.
  test('only the maskable icon is without transparency', () => {
    expect(
      manifest.icons.map(
        ({ src }) => pngOf(publicPngs[`../public${src}`] ?? '').hasTransparency,
      ),
    ).toEqual([true, true, false])
  })

  // The home-screen icon iOS uses is not in the manifest: it is the
  // `apple-touch-icon` in the head, which takes precedence there. It is
  // 180 pixels and solid, since iOS fills transparency with a colour of
  // its own.
  test('the icon for iOS is 180 pixels and solid', () => {
    const appleTouchIcon = pngOf(
      publicPngs['../public/apple-touch-icon.png'] ?? '',
    )

    expect(appleTouchIcon).toEqual({
      width: 180,
      height: 180,
      hasTransparency: false,
    })
  })

  // The page says where the manifest is, and the file is there: its name
  // is written three times (the file, the constant, the head).
  test('is at the address the head gives', () => {
    expect(MANIFEST_PATH).toBe('/manifest.webmanifest')
    expect(DOCUMENT_HEAD).toContain(
      `<link rel="manifest" href="${MANIFEST_PATH}" />`,
    )
  })

  // The media type registered for a manifest is `application/manifest+json`.
  // Vercel's documentation does not say what type it gives a file ending
  // in `.webmanifest`, so `vercel.json` says it: one rule, for the
  // manifest's address alone. Chrome reads a manifest whatever its type
  // (tried in headless Chrome with three other types), so this is for the
  // browsers that were not tried.
  test('is served with the media type registered for a manifest', () => {
    const typed = vercelConfig.headers.filter(rule =>
      rule.headers.some(({ key }) => key === 'Content-Type'),
    )

    expect(typed).toEqual([
      {
        source: MANIFEST_PATH,
        headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
      },
    ])
  })

  // The manifest is fetched under the policy's `manifest-src`, which this
  // policy does not set, so `default-src` decides: the site only. The
  // manifest and its icons are on the site, so nothing had to be allowed.
  test('is allowed by the content security policy as it stands', () => {
    const policy =
      vercelConfig.headers
        .flatMap(rule => rule.headers)
        .find(({ key }) => key === 'Content-Security-Policy')?.value ?? ''

    expect(policy).toContain("default-src 'self'")
    expect(policy).not.toContain('manifest-src')
    expect(MANIFEST_PATH.startsWith('/')).toBe(true)
    expect(manifest.icons.every(({ src }) => src.startsWith('/'))).toBe(true)
  })

  // Anything under /assets/ is kept by a browser for a year (the caching
  // rule above), which is right only for a file with a hash in its name.
  // The manifest and the icons have fixed names, so they must not be
  // there: a phone would go on using its first copy.
  test('neither the manifest nor an icon is under /assets/', () => {
    expect(
      [MANIFEST_PATH, ...manifest.icons.map(({ src }) => src)].filter(path =>
        path.startsWith('/assets/'),
      ),
    ).toEqual([])
  })
})
