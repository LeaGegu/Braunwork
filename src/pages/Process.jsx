import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'

const formatIndex = (value) => String(value).padStart(2, '0')

function Process() {
  const { process } = useSiteContent()
  const [sectionPhoto] = useSitePhotos('process')

  return (
    <section id="process" className="bw-process bw-grain">
      <div className="bw-wrap bw-proc-grid">
        <div className="bw-pcard bw-dark">
          <div
            aria-label={sectionPhoto.photo.alt || undefined}
            className="bw-pcard-img"
            role="img"
            style={{ backgroundImage: `url(${sectionPhoto.photo.src})`, backgroundPosition: sectionPhoto.position, backgroundSize: sectionPhoto.size }}
          />
          <SampleTag photo={sectionPhoto.photo} />
          <p className="bw-label">{process.label}</p>
          <h2 className="bw-h2">
            {process.heading}{process.heading_accent && <> <em>{process.heading_accent}</em></>}
          </h2>
          <p className="bw-intro">{process.intro}</p>
        </div>

        <ol className="bw-steps">
          {process.steps.map((step, index) => (
            <li key={index} className="bw-step">
              <span className="n">{formatIndex(index + 1)}</span>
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
