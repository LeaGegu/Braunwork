import { useMemo, useRef, useState } from 'react'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'
import { sitePhotos } from '../data/sitePhotos.js'
import AskLink from '../site/AskLink.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { useMotion } from '../site/motion.js'
import { navLabel } from '../site/navItems.js'
import {
  furtherServicePhotoKey,
  inquiryPickFor,
  matchSwatches,
  materialPickFor,
  twoDigits,
} from '../site/siteLogic.js'

// The photo spots are fixed by the layout (src/data/sitePhotoSpots.js);
// titles and descriptions come from the Services and Materials content
// (Website Management), in the same order.

const columnDelays = ['0s', '.08s', '.16s']

export function ServicesSection() {
  const { services } = useSiteContent()
  const productPhotos = useSitePhotos('services')
  const products = productPhotos
    .map((spot, index) => ({ ...spot, ...services.products[index] }))
    .filter((product) => product.title)
  const further = services.other_services ?? []

  return (
    <section className="sec" id="services">
      <div className="w">
        <Fx className="sh16 hb24 bw-head">
          <div>
            <span className="kick">{navLabel('services')}</span>
            <Heading accent={services.heading_accent} main={services.heading} />
          </div>
          <p>{services.intro}</p>
        </Fx>

        <div className="sv16 bw-mosaic">
          {products.map((product, index) => (
            <Fx
              as="article"
              className={`svc16 bw-tile-${index + 1}`}
              d={columnDelays[index % 3]}
              data-service={product.title}
              key={index}
            >
              <figure className="im16">
                <img alt={product.photo.alt} loading="lazy" src={product.photo.src} style={{ objectPosition: product.position }} />
                <SampleTag compact photo={product.photo} />
              </figure>
              <div className="bd16">
                <span className="no16">{twoDigits(index + 1)}</span>
                <h3>{product.title}</h3>
                <p>{product.description}</p>
                <AskLink label={`${services.link_label}: ${product.title}`} pick={inquiryPickFor(product.title)}>
                  {services.link_label}
                </AskLink>
              </div>
            </Fx>
          ))}
        </div>

        {further.length > 0 && (
          <Fx className="al27 bw-tile-other">
            <p className="ah27"><span className="kick">{services.other_label}</span></p>
            <div className="ag27">
              {further.map((name, index) => {
                // No photo spot exists for these yet, so each shows a labelled
                // sample photo that fits its name.
                const photo = sitePhotos[furtherServicePhotoKey(name, index)]
                return (
                  <article className="sa27" data-service={name} key={index} style={{ '--gi': index }}>
                    <figure className="im27">
                      <img alt={photo.alt} loading="lazy" src={photo.src} />
                      <SampleTag compact photo={photo} />
                    </figure>
                    <div className="bd27">
                      <span className="no27">{twoDigits(products.length + index + 1)}</span>
                      <h3>{name}</h3>
                      <AskLink label={`${services.link_label}: ${name}`} pick={inquiryPickFor(name)}>
                        {services.link_label}
                      </AskLink>
                    </div>
                  </article>
                )
              })}
            </div>
          </Fx>
        )}
      </div>
    </section>
  )
}

// The materials: the groups as a list that opens one at a time (a click on
// the open group closes it again), and beside
// it the close-up photos as a sample board. Every material in the list can
// be chosen: its close-up opens on the board (where there is one) and a
// link asks about exactly that material.
export function MaterialsSection() {
  const { materials } = useSiteContent()
  const motion = useMotion()
  const swatchPhotos = useSitePhotos('materials')
  const swatches = swatchPhotos.map((spot, index) => ({ ...spot, ...materials.swatches[index] }))
  const categories = materials.categories
  const matches = useMemo(() => matchSwatches(categories, materials.swatches), [categories, materials.swatches])
  const board = useRef(null)

  // Until a visitor chooses, the first close-up is open and its material is
  // marked in the list.
  const [choice, setChoice] = useState(null)
  const start = { open: matches[0]?.group ?? 0, shown: 0, picked: matches[0] ?? null }
  const { open, shown, picked } = choice ?? start

  const swatchOf = (group, item) => matches.findIndex((match) => match?.group === group && match.item === item)

  const showOnBoard = (index) => {
    const strip = board.current
    const element = strip?.children[index]
    // On a phone the board is a row to swipe: bring the close-up into view.
    if (strip && element && strip.scrollWidth > strip.clientWidth + 4) {
      strip.scrollTo({ left: element.offsetLeft - strip.offsetLeft, behavior: motion ? 'smooth' : 'auto' })
    }
  }

  // A group opens with a click and closes with the next one; opening
  // another group closes the one that was open.
  const toggleGroup = (group) => setChoice({ open: open === group ? null : group, shown, picked })

  const pickItem = (group, item) => {
    const index = swatchOf(group, item)
    setChoice({ open: group, shown: index >= 0 ? index : shown, picked: { group, item } })
    if (index >= 0) showOnBoard(index)
  }

  const pickSwatch = (index) => {
    const match = matches[index]
    setChoice({ open: match ? match.group : open, shown: index, picked: match ?? null })
  }

  const pickedGroup = picked ? categories[picked.group] : null
  const pickedName = pickedGroup?.items?.[picked.item]
  const pickedHasPhoto = picked ? swatchOf(picked.group, picked.item) >= 0 : false

  return (
    <section className="sec alt" id="materials">
      <div className="w">
        <Fx className="sh16 hb24 bw-head">
          <div>
            <span className="kick">{navLabel('materials')}</span>
            <Heading accent={materials.heading_accent} main={materials.heading} />
          </div>
          <p>{materials.intro}</p>
        </Fx>

        <Fx className="mt26 bw-mat-grid">
          <div aria-label="Groups of materials" className="ix26 bw-spec" role="group">
            {categories.map((category, group) => {
              const isOpen = open === group
              return (
                <div className={`it26${isOpen ? ' on' : ''}`} key={group}>
                  <button
                    aria-controls={`bw-materials-${group}`}
                    aria-expanded={isOpen}
                    onClick={() => toggleGroup(group)}
                    type="button"
                  >
                    <span aria-hidden="true" className="n">{twoDigits(group + 1)}</span>
                    <span className="t">{category.title}</span>
                    <span aria-hidden="true" className="x" />
                  </button>
                  <div className="ls26" id={`bw-materials-${group}`} inert={!isOpen}>
                    <ul>
                      {category.items.map((item, index) => {
                        const isPicked = picked?.group === group && picked.item === index
                        const hasPhoto = swatchOf(group, index) >= 0
                        return (
                          <li key={index} style={{ '--k': index }}>
                            <button
                              aria-pressed={isPicked}
                              className={`mi27${hasPhoto ? ' cu27' : ''}`}
                              onClick={() => pickItem(group, index)}
                              type="button"
                            >
                              <span>{item}</span>
                              {hasPhoto && <span className="sr">(close-up photo)</span>}
                              <i aria-hidden="true" />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="bd26">
            <div aria-label="Close-up photos of materials" className="st26 bw-swatches" ref={board} role="group">
              {swatches.map((swatch, index) => (
                <button
                  aria-label={`Close-up: ${[swatch.name, swatch.note].filter(Boolean).join(', ')}`}
                  aria-pressed={shown === index}
                  className="sp26"
                  key={index}
                  onClick={() => pickSwatch(index)}
                  style={{ '--gi': index }}
                  type="button"
                >
                  {/* The close-up keeps one size, so a closed strip shows a
                      slice of the same picture the open one shows whole. */}
                  <span
                    aria-hidden="true"
                    className="cu26"
                    style={{
                      backgroundImage: `url(${swatch.photo.src})`,
                      backgroundSize: swatch.size,
                      backgroundPosition: swatch.position,
                    }}
                  />
                  <span aria-hidden="true" className="vt26">{swatch.name}</span>
                  <span className="nm26"><b>{swatch.name}</b><i>{swatch.note}</i></span>
                  <SampleTag compact photo={swatch.photo} />
                </button>
              ))}
            </div>
            <div aria-live="polite" className="cap26 pk27">
              {pickedName ? (
                <>
                  <p>
                    <b>{pickedName}</b>
                    <span>{pickedGroup.title}{pickedHasPhoto ? '' : ' · no close-up photo yet'}</span>
                  </p>
                  <AskLink label={`Ask about this material: ${pickedName}`} pick={materialPickFor(pickedGroup.title, pickedName)}>
                    Ask about this material
                  </AskLink>
                </>
              ) : (
                <p><span>Choose a material in the list to see it closer and to ask about it.</span></p>
              )}
            </div>
          </div>
        </Fx>
      </div>
    </section>
  )
}

function Services() {
  return (
    <>
      <ServicesSection />
      <MaterialsSection />
    </>
  )
}

export default Services
