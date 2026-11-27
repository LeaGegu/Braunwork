import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'

function Process() {
  const steps = [
    {
      number: '01',
      title: 'Consultation',
      description:
        'We discuss your ideas, requirements, preferred style, budget, and project goals to understand what you need.',
    },
    {
      number: '02',
      title: 'Planning & Design',
      description:
        'We develop the project approach, discuss materials and specifications, and prepare the necessary designs and plans.',
    },
    {
      number: '03',
      title: 'Execution',
      description:
        'Our team carries out the agreed construction, fabrication, or installation work with attention to detail and quality.',
    },
    {
      number: '04',
      title: 'Completion & Turnover',
      description:
        'We complete the project, review the finished work, and prepare the space for handover.',
    },
  ]

  return (
    <section id="process" className="bw-process bw-grain">
      <div className="bw-wrap bw-proc-grid">
        <div className="bw-pcard bw-dark">
          <div
            aria-label={sitePhotos.blueprint.alt}
            className="bw-pcard-img"
            role="img"
            style={{ backgroundImage: `url(${sitePhotos.blueprint.src})` }}
          />
          <SampleTag photo={sitePhotos.blueprint} />
          <p className="bw-label">04 — Our process</p>
          <h2 className="bw-h2">
            A clear, practical path <em>from concept to completion.</em>
          </h2>
          <p className="bw-intro">
            Every project starts with understanding your needs and ends with
            delivering a space built with care and purpose.
          </p>
        </div>

        <ol className="bw-steps">
          {steps.map((step) => (
            <li key={step.number} className="bw-step">
              <span className="n">{step.number}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export default Process
