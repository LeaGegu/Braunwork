import { useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import Fx from './Fx.jsx'
import ProjectPhoto from './ProjectPhoto.jsx'
import { journeyCompareText } from './journey.js'
import { twoDigits } from './siteLogic.js'

// The Build Journey: the picture of the chosen stage, and beside it the
// stages to choose from. With a before/after pair there is one more choice:
// both pictures in one frame and a line to drag across them.
//
// stages: [{ key, title, text, photo: { src, alt, sample? } | null }]
// pair:   { before: { src, alt, sample? }, after: { src, alt, sample? }, text? } | null
// `text` is the sentence under the choice (a project's own description, or
// the standard one). With nothing but a pair, the frame stands alone at
// full width.
// A photo's `src` may be undefined (still being fetched) or null (cannot be
// shown); `photo: null` leaves the frame empty (the answer is not in yet).

function Compare({ pair }) {
  const [cut, setCut] = useState(50)
  return (
    <div className="cmp" style={{ '--cut': `${cut}%` }}>
      <div className="b"><ProjectPhoto alt={pair.before.alt} url={pair.before.src} /></div>
      <div className="a"><ProjectPhoto alt={pair.after.alt} url={pair.after.src} /></div>
      <SampleTag photo={pair.before.sample ? pair.before : pair.after} />
      <span className="tg l">Before</span>
      <span className="tg r">After</span>
      <span aria-hidden="true" className="ln" />
      <input
        aria-label="Drag to compare before and after"
        max="100"
        min="0"
        onChange={(event) => setCut(Number(event.target.value))}
        type="range"
        value={cut}
      />
    </div>
  )
}

// One choice in the list: a stage with its number, or the before/after pair.
function Choice({ entry, number, pressed, first, last, onChoose }) {
  const isStage = number !== null
  const thumb = isStage && typeof entry.photo?.src === 'string' ? entry.photo.src : null
  return (
    <button
      aria-pressed={pressed}
      className={`st17${isStage ? '' : ' cb17'}${thumb ? '' : ' np17'}`}
      data-first={first ? '' : undefined}
      data-last={last ? '' : undefined}
      onClick={onChoose}
      type="button"
    >
      <span aria-hidden={isStage ? undefined : 'true'} className="no17">{isStage ? twoDigits(number) : '⇆'}</span>
      <span className="tx17">
        <strong>{entry.title}</strong>
        <span>{entry.text}</span>
      </span>
      {thumb && <img alt="" decoding="async" loading="lazy" src={thumb} />}
    </button>
  )
}

function BuildJourney({ stages, pair = null }) {
  const entries = pair
    ? [...stages, { key: 'compare', title: journeyCompareText.title, text: pair.text || journeyCompareText.text }]
    : stages
  const [chosen, setChosen] = useState(entries[0]?.key ?? '')
  const current = entries.some((entry) => entry.key === chosen) ? chosen : (entries[0]?.key ?? '')
  const alone = entries.length < 2

  return (
    <Fx className={`jr17 bw-journey${alone ? ' one17' : ''}`}>
      <div className="vw17">
        {stages.map((stage, index) => (
          <figure className="pc17" data-hidden={current !== stage.key ? '' : undefined} key={stage.key}>
            {stage.photo && <ProjectPhoto alt={stage.photo.alt} url={stage.photo.src} />}
            <figcaption>
              <SampleTag photo={stage.photo} />
              <span className="tg17">{twoDigits(index + 1)} · {stage.title}</span>
            </figcaption>
          </figure>
        ))}
        {pair && (
          <div className="pc17 cw17" data-hidden={current !== 'compare' ? '' : undefined}>
            <Compare pair={pair} />
          </div>
        )}
      </div>
      {!alone && (
        <div
          aria-label="Stages of the project"
          className="ls17"
          role="group"
          style={{ gridTemplateRows: `repeat(${entries.length}, minmax(0, 1fr))` }}
        >
          {entries.map((entry, index) => {
            const isStage = index < stages.length
            return (
              <Choice
                entry={entry}
                first={isStage && index === 0}
                key={entry.key}
                last={isStage && index === stages.length - 1}
                number={isStage ? index + 1 : null}
                onChoose={() => setChosen(entry.key)}
                pressed={current === entry.key}
              />
            )
          })}
        </div>
      )}
    </Fx>
  )
}

export default BuildJourney
