import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AskLink from '../site/AskLink.jsx'
import ClosingBand from '../site/ClosingBand.jsx'
import { Crumb, DetailFrame, DetailMessage, DetailPhoto, MaterialIndex, PhotoSheet } from '../site/DetailParts.jsx'
import Fx from '../site/Fx.jsx'
import Heading from '../site/Heading.jsx'
import PhotoViewer from '../site/PhotoViewer.jsx'
import { countText, longestWord, slugsOf } from '../site/detailPages.js'
import { navLabel } from '../site/navItems.js'
import { materialPickFor, twoDigits } from '../site/siteLogic.js'
import { useContentReady, useDetailHead, useMaterialGroups, viewerPhotos } from '../site/useDetailContent.js'

// The page of one group of materials (/materials/<name>): every material
// of the group in the order of Website Management. A material with
// close-up photos is a chapter of its own (its photos uncropped, with
// their descriptions); the others stand as short lines between them. Each
// asks about exactly that material. The address comes from the group's
// title in Website Management. Pictures of the group as a whole (W6; not
// of one material, so they need no material's name) come first, right
// after the opening.

// The materials of a group in page order: a chapter for each one with
// photos (its photos on the left and right in turn), and the ones without
// photos together in a short list.
function blocksOf(items) {
  const blocks = []
  let chapters = 0
  items.forEach((item, index) => {
    if (item.swatch?.pictures.length) {
      blocks.push({ kind: 'chapter', item, index, side: chapters % 2 === 0 ? 'l' : 'r' })
      chapters += 1
      return
    }
    const last = blocks[blocks.length - 1]
    if (last?.kind === 'rows') last.rows.push({ item, index })
    else blocks.push({ kind: 'rows', rows: [{ item, index }] })
  })
  return blocks
}

function MaterialBody({ slug }) {
  const ready = useContentReady()
  const { materials, groups, fail } = useMaterialGroups()
  const group = groups.find((entry) => entry.slug === slug) ?? null
  const status = !ready ? 'loading' : group ? 'found' : 'missing'
  useDetailHead(status === 'found' ? group.title : status === 'missing' ? 'Materials not found' : null, slug)
  const [viewing, setViewing] = useState(null)

  const crumb = <Crumb label={navLabel('materials')} number={group?.number} to="/#materials" />
  if (status === 'loading') {
    return (
      <DetailMessage crumb={crumb} title="Loading…">
        <p role="status">One moment, please.</p>
      </DetailMessage>
    )
  }
  if (status === 'missing') {
    return (
      <DetailMessage crumb={crumb} title="Materials not found">
        <p>These materials are not on our website, or their name has changed.</p>
        <Link className="btn" to="/#materials">See our materials</Link>
      </DetailMessage>
    )
  }

  const anchors = slugsOf(group.items.map((item) => item.name)).map((part) => `m-${part}`)
  // Every close-up of the group, in page order, for the full-screen view;
  // each knows its number on the page. A close-up without a description of
  // its own (one is not required) is described by its material's name, on
  // the page and full screen alike.
  const pictures = group.items.flatMap((item) => (item.swatch?.pictures ?? []).map((picture) => ({
    ...picture,
    photo: { ...picture.photo, alt: picture.photo.alt || item.name },
    item,
  })))
  // The group's own pictures, numbered before the close-ups; one without a
  // description is described by the group's title.
  const groupPictures = group.pictures.map((picture) => ({ ...picture, photo: { ...picture.photo, alt: picture.photo.alt || group.title } }))
  const numberOf = new Map(pictures.map((picture, index) => [picture, groupPictures.length + index + 1]))

  return (
    <>
      <section className="dp-op dm-op">
        <div className="w g">
          <Fx className="tx" style={{ '--lw': longestWord(group.title) }}>
            {crumb}
            <span aria-hidden="true" className="dp-num">{twoDigits(group.number)}</span>
            <Heading as="h1" main={group.title} />
            {materials.intro && <p className="ds">{materials.intro}</p>}
            <p className="dp-ct">
              {countText(group.items.length, 'option')}
              {groupPictures.length > 0 ? ` · ${countText(groupPictures.length, 'photograph')}` : ''}
              {pictures.length > 0 ? ` · ${countText(pictures.length, 'close-up photo')}` : ''}
            </p>
          </Fx>
          {/* The list of the group's materials leads to their chapters; a
              group without photos is only lines, which say the same. */}
          {pictures.length > 0 && (
          <Fx as="nav" aria-label={`In ${group.title}`} className="dm-ix" d=".1s">
            {group.items.map((item, index) => (
              <a href={`#${anchors[index]}`} key={anchors[index]}>
                <span className="n">{twoDigits(index + 1)}</span>
                <span className="t">{item.name}</span>
                {item.swatch?.pictures.length ? <span className="c">{countText(item.swatch.pictures.length, 'photo')}</span> : null}
              </a>
            ))}
          </Fx>
          )}
        </div>
      </section>

      {groupPictures.length > 0 && (
        <section aria-label={`Pictures: ${group.title}`} className="dp-ps dm-ps">
          <div className="w">
            <PhotoSheet first={1} onFail={fail} onOpen={setViewing} pictures={groupPictures} />
          </div>
        </section>
      )}

      {blocksOf(group.items).map((block) => {
        if (block.kind === 'rows') {
          return (
            <section className="dm-rows" key={`rows-${block.rows[0].index}`}>
              <div className="w">
                <Fx as="ul">
                  {block.rows.map(({ item, index }) => (
                    <li id={anchors[index]} key={anchors[index]}>
                      <span className="n">{twoDigits(index + 1)}</span>
                      <span className="t">{item.name}</span>
                      <AskLink label={`Ask about this material: ${item.name}`} pick={materialPickFor(group.title, item.name)}>
                        Ask about this material
                      </AskLink>
                    </li>
                  ))}
                </Fx>
              </div>
            </section>
          )
        }
        const { item, index, side } = block
        const own = pictures.filter((picture) => picture.item === item)
        const [first, ...more] = own
        return (
          <article className="dm-ch" data-side={side} id={anchors[index]} key={anchors[index]}>
            <div className="w g">
              <Fx className="tx">
                <span className="n">{twoDigits(index + 1)}</span>
                <h2>{item.name}</h2>
                {item.swatch.note && <p className="nt">{item.swatch.note}</p>}
                {own.length > 1 && <p className="dp-ct">{countText(own.length, 'close-up photo')}</p>}
                <AskLink label={`Ask about this material: ${item.name}`} pick={materialPickFor(group.title, item.name)}>
                  Ask about this material
                </AskLink>
              </Fx>
              <div className="dm-ph">
                <DetailPhoto
                  className="ld"
                  number={numberOf.get(first)}
                  onOpen={() => setViewing(numberOf.get(first) - 1)}
                  picture={first}
                />
                {more.length > 0 && (
                  <div className="mr">
                    {more.map((picture) => (
                      <DetailPhoto
                        key={picture.photo.src}
                        number={numberOf.get(picture)}
                        onFail={fail}
                        onOpen={() => setViewing(numberOf.get(picture) - 1)}
                        picture={picture}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </article>
        )
      })}

      <section className="sec alt dp-mx">
        <div className="w g">
          <Fx className="dh hb24">
            <span className="kick">{navLabel('materials')}</span>
            <Heading accent={materials.heading_accent} main={materials.heading} />
          </Fx>
          <Fx d=".08s">
            <MaterialIndex current={group.slug} groups={groups} />
          </Fx>
        </div>
      </section>

      <ClosingBand />

      <PhotoViewer
        className="bw-mat-viewer"
        label={`${groupPictures.length ? 'Pictures' : 'Close-ups'}: ${group.title}`}
        onChange={setViewing}
        open={viewing}
        photos={viewerPhotos([...groupPictures, ...pictures])}
        title={group.title}
      />
    </>
  )
}

function MaterialPage() {
  const { slug } = useParams()
  return (
    <DetailFrame currentPage="materials">
      <MaterialBody key={slug} slug={slug} />
    </DetailFrame>
  )
}

export default MaterialPage
