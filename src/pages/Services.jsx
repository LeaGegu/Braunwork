import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useMorePhotos, useSitePhotos } from '../components/useSitePhotos.js'
import AskLink from '../site/AskLink.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import { countText, materialPath, servicePath, slugsOf, tilePulls } from '../site/detailPages.js'
import { useMotion } from '../site/motion.js'
import { navLabel } from '../site/navItems.js'
import {
  inquiryPickFor,
  matchSwatches,
  materialPickFor,
  twoDigits,
} from '../site/siteLogic.js'
import { useFurtherServices, usePhotoShapes, useServiceList } from '../site/useDetailContent.js'

// The photo spots are fixed by the layout (src/data/sitePhotoSpots.js);
// titles and descriptions come from the Services and Materials content
// (Website Management), in the same order. The home page is the overview:
// each service is one tile with its first picture, and leads to the
// service's own page (/services/<name>, src/pages/ServicePage.jsx), where
// all its pictures (the Photos document's services_more_N) are shown with
// their descriptions. A tile's frame takes the shape of its photo (wide or
// upright), so it never cuts away half of it. A material close-up can have
// further pictures (materials_more_N): another click shows the next one;
// each material group has its own page as well (/materials/<name>). Each
// further service has a photo spot of its own (services_other), which shows
// a sample that fits the name until a photo is published for it; one with a
// description or further pictures (W6) leads to a page of its own too.

const columnDelays = ['0s', '.08s', '.16s']

export function ServicesSection() {
  const { services, list: products } = useServiceList()
  const shapes = usePhotoShapes(products.map((product) => product.photo?.src))
  const tileShapes = products.map((product) => shapes[product.photo?.src])
  const pulls3 = tilePulls(tileShapes, 3)
  const pulls2 = tilePulls(tileShapes, 2)
  // Until a photo is published for it, each further service shows a
  // labelled sample photo that fits its name.
  const { list: further } = useFurtherServices(products.map((product) => product.title))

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
              data-shape={shapes[product.photo.src] ?? undefined}
              key={index}
              style={{ '--pull3': pulls3[index], '--pull2': pulls2[index] }}
            >
              <figure className="im16">
                <img alt={product.photo.alt} loading="lazy" src={product.photo.src} style={{ objectPosition: product.position }} />
                {product.pictures.length > 1 && (
                  <span className="pc29">{countText(product.pictures.length, 'photo')}</span>
                )}
                <SampleTag compact photo={product.photo} />
              </figure>
              <div className="bd16">
                <span className="no16">{twoDigits(product.number)}</span>
                <h3>{product.title}</h3>
                <p>{product.description}</p>
                <Link aria-label={`${product.title}: see the service`} className="lk2" to={servicePath(product.slug)}>
                  See the service <span aria-hidden="true">→</span>
                </Link>
              </div>
            </Fx>
          ))}
        </div>

        {further.length > 0 && (
          <Fx className="al27 bw-tile-other">
            <p className="ah27"><span className="kick">{services.other_label}</span></p>
            <div className="ag27">
              {further.map((entry, index) => {
                const { photo, position, title: name } = entry
                return (
                  <article className="sa27" data-service={name} key={index} style={{ '--gi': index }}>
                    <figure className="im27">
                      <img alt={photo.alt} loading="lazy" src={photo.src} style={{ objectPosition: position }} />
                      {entry.hasPage && entry.pictures.length > 1 && (
                        <span className="pc29">{countText(entry.pictures.length, 'photo')}</span>
                      )}
                      <SampleTag compact photo={photo} />
                    </figure>
                    <div className="bd27">
                      <span className="no27">{twoDigits(entry.number)}</span>
                      <h3>{name}</h3>
                      {entry.hasPage
                        ? (
                            <Link aria-label={`${name}: see the service`} className="lk2" to={servicePath(entry.slug)}>
                              See the service <span aria-hidden="true">→</span>
                            </Link>
                          )
                        : (
                            <AskLink label={`${services.link_label}: ${name}`} pick={inquiryPickFor(name)}>
                              {services.link_label}
                            </AskLink>
                          )}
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
  const { sets: moreCloseUps, fail } = useMorePhotos('materials')
  // Which of its pictures each close-up shows (the first until a visitor
  // asks for the next one).
  const [turns, setTurns] = useState({})
  const swatches = swatchPhotos.map((spot, index) => {
    const pictures = [spot, ...moreCloseUps[index]]
    const turn = (turns[index] ?? 0) % pictures.length
    return { ...pictures[turn], ...materials.swatches[index], pictures, turn }
  })
  const categories = materials.categories
  const groupSlugs = slugsOf(categories.map((category) => category.title))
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

  // A material without a close-up leaves no close-up open on the board, so
  // the board never shows one material's photo under another's name.
  const pickItem = (group, item) => {
    const index = swatchOf(group, item)
    setChoice({ open: group, shown: index, picked: { group, item } })
    if (index >= 0) showOnBoard(index)
  }

  // A click on a close-up opens it; another click on the open one shows
  // its next picture, where it has more than one.
  const pickSwatch = (index) => {
    if (index === shown && swatches[index].pictures.length > 1) {
      setTurns((current) => ({ ...current, [index]: (swatches[index].turn + 1) % swatches[index].pictures.length }))
      return
    }
    const match = matches[index]
    setChoice({ open: match ? match.group : open, shown: index, picked: match ?? null })
  }

  // The next picture of the open close-up is fetched ahead, so the step to
  // it does not show an empty frame.
  const upcoming = swatches[shown] && swatches[shown].pictures.length > 1
    ? swatches[shown].pictures[(swatches[shown].turn + 1) % swatches[shown].pictures.length].photo.src
    : null
  useEffect(() => {
    if (!upcoming) return undefined
    const loader = new Image()
    loader.onerror = () => fail(upcoming)
    loader.src = upcoming
    return () => { loader.onerror = null }
  }, [upcoming, fail])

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
                      <li className="gp29">
                        <Link className="lk2" to={materialPath(groupSlugs[group])}>
                          See all {category.title} <span aria-hidden="true">→</span>
                        </Link>
                      </li>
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
                  aria-label={[
                    `Close-up: ${[swatch.name, swatch.note].filter(Boolean).join(', ')}`,
                    swatch.pictures.length > 1 && `picture ${swatch.turn + 1} of ${swatch.pictures.length}`,
                    swatch.pictures.length > 1 && shown === index && 'press again for the next picture',
                  ].filter(Boolean).join('; ')}
                  aria-pressed={shown === index}
                  className={`sp26${swatch.pictures.length > 1 ? ' more28' : ''}`}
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
                    key={swatch.photo.src}
                    style={{
                      backgroundImage: `url(${swatch.photo.src})`,
                      backgroundSize: swatch.size,
                      backgroundPosition: swatch.position,
                    }}
                  />
                  <span aria-hidden="true" className="vt26">{swatch.name}</span>
                  <span className="nm26"><b>{swatch.name}</b><i>{swatch.note}</i></span>
                  {swatch.pictures.length > 1 && (
                    <span aria-hidden="true" className="tn28">
                      <b>{swatch.turn + 1} / {swatch.pictures.length}</b>
                      <i>Next close-up</i>
                    </span>
                  )}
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
