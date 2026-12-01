import { Stage } from '../../../vendor/stageshow/kit/stage'
import { Roll } from '../../../vendor/stageshow/kit/motion/Roll'
import type { Act } from '../../../vendor/stageshow/kit/act'
import './hero.css'

// The example hero: world.md on one side, the page it makes on the other.
// The story is the workshop's one rule: change the canon, then the code.
// Replace this file with a demo of your own product.

type S = { accent: boolean; dark: boolean; verified: boolean }
const initial: S = { accent: false, dark: false, verified: false }

const WIDE = { w: 1010, h: 496 }
const COMPACT = { w: 270, h: 605 }
const REST = { wide: { x: 960, y: 440 }, compact: { x: 236, y: 560 } }

async function script(a: Act<S>) {
  await a.wait(1200)
  a.mark('accent')
  await a.click('row-accent')
  a.put({ accent: true })
  await a.wait(1600)
  a.mark('dark')
  await a.click('row-mode')
  a.put({ dark: true })
  await a.wait(1600)
  a.mark('verify')
  await a.click('verify')
  a.put({ verified: true })
  await a.wait(2400)
  a.put({ accent: false, dark: false, verified: false })
  await a.move(REST[a.layout])
  await a.wait(600)
}

export default function HeroDemo() {
  return (
    <Stage<S>
      width={WIDE.w}
      height={WIDE.h}
      compact={{ below: 620, width: COMPACT.w, height: COMPACT.h }}
      theme="dark"
      initial={initial}
      poster={{ accent: true, dark: true, verified: true }}
      script={script}
      cursor={{ at: REST, style: 'touch' }}
      className="hd"
    >
      {(s) => (
        <div className="hd-screen">
          <div className="hd-canon">
            <p className="hd-file">world.md</p>
            <div className="hd-row" data-target="row-accent">
              <span>Accent</span>
              <Roll>{s.accent ? 'vermilion' : 'ink'}</Roll>
            </div>
            <div className="hd-row" data-target="row-mode">
              <span>Page</span>
              <Roll>{s.dark ? 'dark' : 'light'}</Roll>
            </div>
            <div className="hd-row">
              <span>Type</span>
              <span>system face</span>
            </div>
            <div className="hd-verify" data-target="verify" data-on={s.verified || undefined}>
              <i />
              <Roll>{s.verified ? 'make verify passed' : 'make verify'}</Roll>
            </div>
          </div>
          <div className="hd-page" data-dark={s.dark || undefined}>
            <div className="hd-bar"><i /><b /><b /></div>
            <div className="hd-title" />
            <div className="hd-line" />
            <div className="hd-line hd-short" />
            <div className="hd-button" data-accent={s.accent || undefined} />
            <div className="hd-card"><div className="hd-line" /><div className="hd-line hd-short" /></div>
          </div>
        </div>
      )}
    </Stage>
  )
}
