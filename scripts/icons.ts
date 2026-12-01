// icons.ts: draws the icons a phone uses for the site's home-screen tile.
//
// What this file is. A script run by hand, not part of the app or of the
// build: `bun run icons`. It draws three PNG files from the one drawing of
// the mark, public/favicon.svg, and saves them in public/:
//
//   icon-192.png            the mark on its navy disc, corners transparent
//   icon-512.png            the same, larger
//   icon-maskable-512.png   the mark, smaller, on a full square of navy
//
// The web app manifest (public/manifest.webmanifest) lists all three. The
// files are committed. Run the script again, and commit the result, if
// favicon.svg changes. The two older icons, favicon-48.png and
// apple-touch-icon.png, were drawn the same way before this script
// existed, and are left as they are.
//
// Why two kinds. Chrome will not offer to install a site without a 192
// pixel and a 512 pixel icon. Those two are the favicon as it is. Android
// then cuts the tile's icon to a shape of the phone maker's choosing: a
// circle, a rounded square, a "squircle". An icon marked `maskable` says it
// can take that: its ground runs to every edge, and everything that
// matters sits inside the "safe zone", a circle in the middle with a
// radius of 40% of the icon's width. Without one, Android shrinks the
// ordinary icon onto a white ground. The favicon's disc has transparent
// corners and its mark reaches 43% from the centre, so it does not
// qualify, and the maskable icon is a drawing of its own: a navy square,
// and the same mark at 78% of its size.
//
// How it draws. A browser does the drawing, as it does for anyone who
// opens the SVG: this script starts Chrome with no window (`--headless`),
// has it load a small page that shows the SVG as an image at the size
// wanted, and has it save a screenshot. Loading the SVG as an image, and
// not pasting it into the page, is on purpose: a file is read by stricter
// rules than markup in a page, and the favicon once failed them
// (FINDINGS.md, "An SVG that a browser draws inline can still fail as an
// image").
//
// It needs Chrome, and nothing else: no package and no secret. Set
// CHROME_PATH if Chrome is not at the path below.
//
// This file is outside src, so it is not type-checked or linted, like
// scripts/og-image.ts and vite.config.ts. Bun runs TypeScript as it is.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CHROME = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome'
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))

// The drawing everything is made from.
const favicon = await readFile(join(PUBLIC, 'favicon.svg'), 'utf8')

// The navy of the favicon's disc, read from the file so that the maskable
// icon's ground cannot drift from it. It is the brand's dark colour, a
// shade off the page's ground (`--color-oxford-dark` in src/styles.css,
// which is #000416).
const disc = /<circle[^>]*fill="(#[0-9a-f]{6})"/i.exec(favicon)?.[1]
// The mark itself: the one `<path>` of the file, with its yellow fill.
const mark = /<path[^>]*\/>/.exec(favicon)?.[0]
if (disc === undefined || mark === undefined) {
  console.error(
    'public/favicon.svg no longer has the circle and the path this script reads.',
  )
  process.exit(1)
}

// How much smaller the mark is drawn on the maskable icon, about the
// centre of the picture. At full size its farthest point is 43% of the
// width from the centre. At 78% that is 33%, inside the safe zone's 40%
// with room to spare. (Measured on the finished file, 2026-12-01: the
// farthest yellow pixel is 171 of 512 pixels from the centre.)
const MASKABLE_SCALE = 0.78

// The maskable drawing: the favicon's own coordinate system (500 by 500),
// a square of the disc's colour over all of it, and the mark, scaled about
// the centre. `translate(250 250) scale(s) translate(-250 -250)` is how SVG
// says "scale about the point 250, 250".
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500" width="500" height="500" fill-rule="evenodd"><rect width="500" height="500" fill="${disc}"/><g transform="translate(250 250) scale(${MASKABLE_SCALE}) translate(-250 -250)">${mark}</g></svg>`

// An SVG as an address a page can load, with the file's text inside it.
const asImageAddress = (svg: string): string =>
  `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

// The page Chrome photographs: nothing but the picture, at the size
// wanted, on a ground that is transparent unless one is given.
const pageFor = (svg: string, size: number, ground: string): string =>
  `<!doctype html><html><body style="margin:0;background:${ground}"><img src="${asImageAddress(svg)}" width="${size}" height="${size}" style="display:block"></body></html>`

// A PNG file says its own size near the start: after the eight bytes of
// signature and the eight that open the first chunk come the width and the
// height, four bytes each. Then one byte for the bit depth and one for the
// colour type: 2 is red, green and blue with no transparency, 6 is the
// same with it.
const describe = (png: Buffer) => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
  hasTransparency: png.readUInt8(25) === 6,
})

const work = await mkdtemp(join(tmpdir(), 'ok-tuner-icons-'))

// Draws one icon. Chrome's flags:
//   --headless                      no window
//   --screenshot=<file>             save a picture of the page and exit
//   --window-size                   the size of the picture, in pixels
//   --force-device-scale-factor=1   one pixel of picture per pixel of page
//   --default-background-color      the colour behind the page, as eight
//                                   hex digits ending in the opacity: all
//                                   zeros is fully transparent
//   --hide-scrollbars               none can appear in the picture
const draw = async (
  name: string,
  svg: string,
  size: number,
  isTransparent: boolean,
): Promise<void> => {
  const page = join(work, `${name}.html`)
  const output = join(PUBLIC, name)
  await writeFile(
    page,
    pageFor(svg, size, isTransparent ? 'transparent' : disc),
  )

  const chrome = Bun.spawn(
    [
      CHROME,
      '--headless',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${size},${size}`,
      `--default-background-color=${isTransparent ? '00000000' : 'ff000000'}`,
      `--screenshot=${output}`,
      `file://${page}`,
    ],
    { stdout: 'ignore', stderr: 'pipe' },
  )
  if ((await chrome.exited) !== 0) {
    console.error(
      `Chrome could not draw ${name}:\n${await new Response(chrome.stderr).text()}`,
    )
    process.exit(1)
  }

  // Chrome exits with success even when it drew something else, so the
  // file is checked: the size asked for, and transparent or not as meant.
  const drawn = describe(await readFile(output))
  if (
    drawn.width !== size ||
    drawn.height !== size ||
    drawn.hasTransparency !== isTransparent
  ) {
    console.error(
      `${name} came out ${drawn.width} by ${drawn.height}, ${drawn.hasTransparency ? 'with' : 'without'} transparency. Wanted ${size} by ${size}, ${isTransparent ? 'with' : 'without'}.`,
    )
    process.exit(1)
  }
  console.log(
    `Saved public/${name}: ${size} by ${size}, ${isTransparent ? 'transparent corners' : 'solid ground'}`,
  )
}

await draw('icon-192.png', favicon, 192, true)
await draw('icon-512.png', favicon, 512, true)
await draw('icon-maskable-512.png', maskable, 512, false)

await rm(work, { recursive: true })
console.log('Look at each file before committing it.')
