import { useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { navLabel } from '../site/navItems.js'
import { twoDigits } from '../site/siteLogic.js'

// The steps on one numbered line over the section's photo: choose a step
// in the line, or go through them with the two arrows.
function Process() {
  const { process } = useSiteContent()
  const [sectionPhoto] = useSitePhotos('process')
  const steps = process.steps
  const [chosen, setChosen] = useState(0)
  const current = chosen < steps.length ? chosen : 0
  const go = (direction) => setChosen((current + direction + steps.length) % steps.length)

  return (
    <section className="scene pr16 bw-proc-grid" id="process">
      <div className="bg">
        <img alt={sectionPhoto.photo.alt} loading="lazy" src={sectionPhoto.photo.src} style={{ objectPosition: sectionPhoto.position }} />
      </div>
      <div className="w sin">
        <Fx className="ph16 hb24 bw-pcard">
          <div>
            <span className="kick">{navLabel('process')}</span>
            <Heading accent={process.heading_accent} main={process.heading} />
          </div>
          <p>{process.intro}</p>
        </Fx>

        <Fx className="box16">
          <div
            aria-label="The steps"
            className="rail16 bw-steps"
            role="group"
            style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
          >
            {steps.map((step, index) => (
              <button aria-pressed={current === index} data-t={index} key={index} onClick={() => setChosen(index)} type="button">
                <i aria-hidden="true" />
                <span className="n">{twoDigits(index + 1)}</span>
                <strong>{step.title}</strong>
              </button>
            ))}
          </div>
          <div className="pan16">
            <div aria-live="polite" className="stk16">
              {steps.map((step, index) => (
                <div className="pp16" data-p={index} data-hidden={current !== index ? '' : undefined} key={index}>
                  <span aria-hidden="true" className="nm16">{twoDigits(index + 1)}</span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
            {steps.length > 1 && (
              <div className="qn16">
                <button aria-label="Previous step" onClick={() => go(-1)} type="button">←</button>
                <span>{current + 1} | {steps.length}</span>
                <button aria-label="Next step" onClick={() => go(1)} type="button">→</button>
              </div>
            )}
          </div>
        </Fx>
      </div>
      <SampleTag className="src" compact photo={sectionPhoto.photo} />
    </section>
  )
}

export default Process
