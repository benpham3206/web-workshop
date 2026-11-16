import { Grid3x3, LockOpen, Check } from 'lucide-react'
import { Stage } from '../../../vendor/stageshow/kit/stage'
import { Popover } from '../../../vendor/stageshow/kit/motion/Popover'
import { Roll } from '../../../vendor/stageshow/kit/motion/Roll'
import type { Act } from '../../../vendor/stageshow/kit/act'
import type { Rect } from '../../../vendor/stageshow/kit/measure'
import './viewfinder.css'

// The ratios, labels and order are the app's own (AspectRatio.swift).
const RATIOS = [
  { id: 'full', value: null, label: 'Full', caption: '16:9' },
  { id: 'imax143', value: 1.43, label: '1.43', caption: 'IMAX' },
  { id: 'flat185', value: 1.85, label: '1.85', caption: 'Flat' },
  { id: 'imax190', value: 1.9, label: '1.90', caption: 'IMAX' },
  { id: 'scope239', value: 2.39, label: '2.39', caption: 'Scope' },
] as const
type RatioId = (typeof RATIOS)[number]['id']

type S = { ratio: RatioId; menu: boolean; rec: boolean; t: number }
const initial: S = { ratio: 'imax143', menu: false, rec: false, t: 0 }

// The picture runs off three edges of the screen; the band has the fourth.
const WIDE = { w: 1010, h: 496, pic: { x: 0, y: 0, w: 882, h: 496 } }
const COMPACT = { w: 270, h: 605, pic: { x: 0, y: 0, w: 270, h: 480 } }
const MENU = { w: 208, h: 228 }
const REST = { wide: { x: 946, y: 300 }, compact: { x: 236, y: 300 } }

// The app's rule: the guide sits in the middle of the 16:9 picture, and its
// long side follows the picture's long side.
function guide(value: number | null, w: number, h: number) {
  if (!value) return { left: 0, top: 0, width: w, height: h }
  const landscape = w > h
  const long = landscape ? w : h
  const short = landscape ? h : w
  const fits = value >= long / short
  const gl = fits ? long : short * value
  const gs = fits ? long / value : short
  const gw = landscape ? gl : gs
  const gh = landscape ? gs : gl
  return { left: (w - gw) / 2, top: (h - gh) / 2, width: gw, height: gh }
}

const code = (t: number) => `00:00:${String(t).padStart(2, '0')}`

async function pick(a: Act<S>, id: RatioId, hold: number) {
  await a.click({ at: 'pill', x: 0.5, y: 0.82 })
  a.put({ menu: true })
  await a.wait(hold)
  await a.click({ at: `opt-${id}`, x: 0.72, y: 0.5 })
  a.put({ ratio: id })
  await a.wait(280)
  a.put({ menu: false })
}

async function script(a: Act<S>) {
  await a.wait(1200)
  a.mark('menu')
  await pick(a, 'scope239', 900)
  await a.wait(1500)
  a.mark('record')
  await a.click('record')
  a.put({ rec: true })
  for (let t = 1; t <= 4; t++) {
    await a.wait(1000)
    a.put({ t })
  }
  await a.wait(900)
  a.mark('stop')
  await a.click('record')
  a.put({ rec: false, t: 0 })
  await a.wait(1100)
  a.mark('back')
  await pick(a, 'imax143', 700)
  await a.move(REST[a.layout])
  await a.wait(400)
}

function menuAt(pill: Rect, compact: boolean) {
  if (!pill.width) return { left: 0, top: 0 }
  // Compact: over the status line whole, so that no word shows cut beside it.
  if (compact) return { left: 16, top: pill.y - MENU.h - 8 }
  const top = pill.y + pill.height / 2 - MENU.h / 2
  return { left: pill.x - MENU.w - 12, top: Math.min(Math.max(top, 16), WIDE.h - MENU.h - 16) }
}

// The camera's picture: a drawn dusk over three ridges. No photograph from the
// app exists yet, and a drawn scene cannot pass for one.
const scene = (
  <svg className="vf-scene" viewBox="0 0 824 464" preserveAspectRatio="xMidYMid slice" aria-hidden>
    <defs>
      <linearGradient id="vf-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" className="vf-sky-a" />
        <stop offset="0.66" className="vf-sky-b" />
      </linearGradient>
      <radialGradient id="vf-glow">
        <stop offset="0" className="vf-glow-a" />
        <stop offset="1" className="vf-glow-b" />
      </radialGradient>
    </defs>
    <rect width="824" height="464" fill="url(#vf-sky)" />
    <circle cx="470" cy="262" r="190" fill="url(#vf-glow)" />
    <circle className="vf-sun" cx="470" cy="262" r="30" />
    <path className="vf-ridge-a" d="M0 300 C70 280 120 300 200 268 S330 300 400 276 S500 296 560 262 S680 240 740 272 S800 262 824 268 V464 H0Z" />
    <path className="vf-ridge-b" d="M0 346 C80 316 150 344 260 310 S400 350 480 326 S600 300 680 322 S780 340 824 318 V464 H0Z" />
    <path className="vf-ridge-c" d="M0 404 C100 370 190 404 320 372 S480 420 580 386 S740 410 824 380 V464 H0Z" />
  </svg>
)

export default function ViewfinderDemo() {
  return (
    <Stage<S>
      width={WIDE.w}
      height={WIDE.h}
      compact={{ below: 620, width: COMPACT.w, height: COMPACT.h }}
      theme="dark"
      initial={initial}
      poster={{ ratio: 'scope239', menu: false, rec: true, t: 4 }}
      script={script}
      cursor={{ at: REST, style: 'touch' }}
      className="vf"
    >
      {(s, rect, layout) => {
        const compact = layout === 'compact'
        const pic = (compact ? COMPACT : WIDE).pic
        const now = RATIOS.find((r) => r.id === s.ratio)!
        const off = s.rec || undefined
        const status = (
          <div className="vf-status vf-quiet" data-off={off}>
            <Roll>{`${now.label} ${now.caption}`}</Roll>
          </div>
        )
        const pill = (
          <div className="vf-pill vf-quiet" data-off={off} data-target="pill" data-open={s.menu || undefined}>
            <Roll>{now.label}</Roll>
          </div>
        )
        const grid = (
          <div className="vf-tool vf-quiet" data-off={off} data-on>
            <Grid3x3 size={compact ? 20 : 24} strokeWidth={1.75} aria-hidden />
          </div>
        )
        const lock = (
          <div className="vf-tool vf-quiet" data-off={off}>
            <LockOpen size={compact ? 20 : 24} strokeWidth={1.75} aria-hidden />
          </div>
        )
        const record = (
          <div className="vf-record" data-target="record" data-rec={off}>
            <i />
          </div>
        )
        const time = (
          <div className="vf-time" data-rec={off}>
            <i />
            <span data-typing>{code(s.t)}</span>
          </div>
        )
        return (
          <div className="vf-screen">
            <div className="vf-pic" style={{ left: pic.x, top: pic.y, width: pic.w, height: pic.h }}>
              {scene}
              <div className="vf-guide" style={guide(now.value, pic.w, pic.h)}>
                <i /><i /><i /><i />
              </div>
            </div>
            {compact ? (
              <div className="vf-band">
                <div className="vf-line">
                  {status}
                  {time}
                </div>
                <div className="vf-row">
                  {pill}
                  {grid}
                  {record}
                  {lock}
                </div>
              </div>
            ) : (
              <div className="vf-band">
                {status}
                <span className="vf-space" />
                {pill}
                {grid}
                {lock}
                <span className="vf-space" />
                {record}
                {time}
                <span className="vf-space" />
              </div>
            )}
            <Popover show={s.menu} origin={compact ? 'bottom left' : 'right center'} className="vf-menu" style={{ ...menuAt(rect('pill'), compact), width: MENU.w }}>
              {RATIOS.map((r) => (
                <div key={r.id} className="vf-opt" data-target={`opt-${r.id}`}>
                  <span className="vf-check" data-on={r.id === s.ratio || undefined}>
                    <Check size={16} strokeWidth={2.25} aria-hidden />
                  </span>
                  {r.label} {r.caption}
                </div>
              ))}
            </Popover>
          </div>
        )
      }}
    </Stage>
  )
}
