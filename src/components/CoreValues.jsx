import { useState } from 'react'

const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI']

// Each core value has two texts; the visitor chooses which one to read.
const audiences = [
  { key: 'internal', label: 'Internal team', hint: 'for the internal team' },
  { key: 'external', label: 'External stakeholders', hint: 'for external stakeholders' },
]

function CoreValue({ value }) {
  const [audience, setAudience] = useState(audiences[0].key)
  return (
    <article>
      <span aria-hidden="true" className="rn">{[...value.title][0]?.toUpperCase()}</span>
      <h3>{value.title}</h3>
      <div aria-label={`${value.title}: choose the text to read`} className="bw-value-tabs" role="group">
        {audiences.map((item) => (
          <button
            aria-label={`${value.title} ${item.hint}`}
            aria-pressed={item.key === audience}
            key={item.key}
            onClick={() => setAudience(item.key)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* Both texts share one place, so the card keeps its height when the
          visitor switches. */}
      <div className="bw-value-texts">
        {audiences.map((item) => (
          <p
            aria-hidden={item.key === audience ? undefined : true}
            className={item.key === audience ? 'is-shown' : ''}
            key={item.key}
          >
            {value[item.key]}
          </p>
        ))}
      </div>
    </article>
  )
}

// The core values of the About section. With `core_values` (a text for the
// internal team and one for external stakeholders per value) each card gets
// two small buttons; without them the older, simple values are shown.
function CoreValues({ about }) {
  const detailed = Array.isArray(about.core_values) && about.core_values.length > 0
  const hasHead = detailed && Boolean(about.core_values_label || about.core_values_title)
  return (
    <div className="bw-values-block">
      {hasHead && (
        <div className="bw-values-head">
          {about.core_values_label && <p className="bw-label">{about.core_values_label}</p>}
          {about.core_values_title && <h3>{about.core_values_title}</h3>}
        </div>
      )}
      {detailed ? (
        <div aria-label="Our core values" className={`bw-values is-detailed has-${about.core_values.length}`}>
          {about.core_values.map((value, index) => <CoreValue key={index} value={value} />)}
        </div>
      ) : (
        <div aria-label="Our core values" className="bw-values">
          {about.values.map((value, index) => (
            <article key={index}>
              <span className="rn">{numerals[index]}</span>
              <h3>{value.title}</h3>
              <p>{value.description}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default CoreValues
