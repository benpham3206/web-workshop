import { Stage } from '../../../vendor/stageshow/kit/stage'
import { Phone, type PhoneFrame } from '../../../vendor/stageshow/kit/phone'
import { Collapse } from '../../../vendor/stageshow/kit/motion/Collapse'
import { Spinner } from '../../../vendor/stageshow/kit/parts/Spinner'
import type { Act } from '../../../vendor/stageshow/kit/act'
import './hero.css'

// The hero: the app's first screen on a phone, drawn in the site's six colors.
// The story is the app's one task. A touch presses Start, a working row holds the
// result's place, the result arrives, and a swipe deletes it so the loop can begin again.
// Replace the rows and the script with your own product's first useful result.

type S = { row: 'none' | 'working' | 'done'; swipe: number }
const initial: S = { row: 'none', swipe: 0 }

// Which frame draws the phone. This is the one place to choose it, and the choice is the builder's.
//
//   'pro'      the default: a drawn titanium band, black glass, and a Dynamic Island.
//   'outline'  line art with no island: a generic phone.
//   'soft'     a pale band with no island and no status bar: a generic phone.
//   'bare'     the screen alone: a generic phone.
//   'photo'    a product bezel that Apple provides. Put the image in public/ and name it in hero.css as
//              --ss-phone-photo-light (and --ss-phone-photo-dark) on .ad .ss-phone. Without one the kit
//              draws 'pro'. Show the whole device: raise STAGE.h and drop the fade at the stage's foot.
//
// What each takes on, from Apple's marketing guidelines for developers, read 2026-12-14:
// https://developer.apple.com/app-store/marketing/guidelines/
//
// Not permitted: "Rendering in 3D or creating any simulation of an Apple product".
// "If your marketing contains illustrations of generic devices, ensure that these devices do not include
// details that are unique to Apple products, such as the iPhone Home button, sensor housing, Ring/Silent
// switch, or volume controls." 'pro' draws Apple's sensor housing, so that sentence does not cover it.
//
// Apple's product images: "Use Apple product images “as is” and without modification." Their licence runs
// "only in connection with Your applications that are available for download on the App Store" and "only
// while You are a member of the Apple Developer Program."
const FRAME: PhoneFrame = 'pro'

// hero.css names this size too, so the page draws the stage at its scale before this script runs.
export const STAGE = { w: 340, h: 560 }
const PHONE = { width: 300, left: 20, top: 24 }
// The phone's screen is drawn at iPhone points (402 across, plus 13 of frame on each side) and
// scaled to the frame, so a move measured on the stage is this much larger inside the screen.
const SCREEN_SCALE = 428 / PHONE.width
const DELETE = 84
const REST = { x: 300, y: 500 }
// Enough earlier results to run past the fade at the stage's foot, so the list never ends in a void.
const FILLER = [62, 48, 70, 54, 44, 66, 50, 58, 46, 60]

async function script(a: Act<S>) {
  await a.wait(1100)
  a.mark('start')
  await a.click('start')
  a.put({ row: 'working' })
  await a.wait(1700)
  a.put({ row: 'done' })
  a.mark('result')
  await a.wait(2800)
  const row = a.center('row')
  await a.move({ x: row.x + 60, y: row.y })
  await a.drag({ x: row.x + 60 - DELETE / SCREEN_SCALE, y: row.y }, (at, from) => a.put({ swipe: (at.x - from.x) * SCREEN_SCALE }))
  a.put({ swipe: -DELETE })
  await a.wait(500)
  await a.click('delete')
  a.put({ row: 'none' })
  await a.wait(500)
  a.put({ swipe: 0 })
  await a.move(REST)
  await a.wait(700)
}

// A swiped row slides under the list's leading edge. Its words fade with the finger, so the
// edge never shows half a word.
function fadeUnderSwipe(swipe: number) {
  if (swipe >= 0) return undefined
  return { opacity: Math.max(0, 1 + (swipe / DELETE) * 1.5), transition: 'none' }
}

export default function AppDemo({ name }: { name: string }) {
  return (
    <Stage<S>
      width={STAGE.w}
      height={STAGE.h}
      initial={initial}
      poster={{ row: 'done', swipe: 0 }}
      script={script}
      cursor={{ at: REST, style: 'touch' }}
      className="ad"
    >
      {(s) => (
        <Phone frame={FRAME} width={PHONE.width} style={{ position: 'absolute', left: PHONE.left, top: PHONE.top }}>
          <div className="ad-app">
            <div className="ad-bar">
              <span className="ad-start" data-target="start" aria-hidden>
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              </span>
            </div>
            <p className="ad-title">{name}</p>
            <div className="ad-list">
              <Collapse open={s.row !== 'none'}>
                <div className="ad-slot">
                  {/* At rest its color would show as a thin line around the row's rounded corner. */}
                  <span className="ad-delete" data-target="delete" style={{ visibility: s.swipe < 0 ? 'visible' : 'hidden' }}>Delete</span>
                  <div className="ad-row" data-target="row" data-state={s.row} style={{ transform: `translateX(${Math.min(0, s.swipe)}px)` }}>
                    <span className="ad-working"><Spinner size={20} /> Working</span>
                    <span className="ad-result" style={fadeUnderSwipe(s.swipe)}><b>It works.</b><i>9:41:07 AM</i></span>
                    <span className="ad-stop">Stop</span>
                  </div>
                </div>
              </Collapse>
              {FILLER.map((width, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: FILLER is a fixed list that never reorders.
                <div className="ad-row ad-filler" key={index}>
                  <span className="ad-result"><b style={{ width: `${width}%` }} /><i /></span>
                </div>
              ))}
            </div>
          </div>
        </Phone>
      )}
    </Stage>
  )
}
