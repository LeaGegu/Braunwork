import { useRef } from 'react'
import { useWordLines } from './motion.js'

// The words of a heading, each in a small frame it can rise in. They stay
// ordinary text for a screen reader and for copying.
function Words({ text }) {
  return String(text ?? '').split(/(\s+)/).map((part, index) => {
    if (part === '') return null
    if (part.trim() === '') return ' '
    return <span className="w24" key={index}><span>{part}</span></span>
  })
}

// A section heading: the main words, then the accent words in the brand
// colour.
function Heading({ as: Tag = 'h2', main, accent = '', className, id }) {
  const ref = useRef(null)
  useWordLines(ref, `${main}|${accent}`)
  return (
    <Tag className={className} id={id} ref={ref}>
      <Words text={main} />
      {accent ? <> <span className="tp"><Words text={accent} /></span></> : null}
    </Tag>
  )
}

export default Heading
