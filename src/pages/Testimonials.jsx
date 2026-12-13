import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'

const formatIndex = (value) => String(value).padStart(2, '0')

function Testimonials() {
  const { reviews: content } = useSiteContent()
  const [sectionPhoto] = useSitePhotos('reviews')
  // Hidden reviews and mentions never reach the page.
  const reviews = content.reviews.filter((item) => !item.hidden)
  const notableMentions = content.mentions.filter((item) => !item.hidden)
  const [activeReview, setActiveReview] = useState(0)
  const reviewIndex = reviews.length > 0 ? activeReview % reviews.length : 0
  const review = reviews[reviewIndex]

  const showReview = (step) => {
    setActiveReview((current) => ((current % reviews.length) + step + reviews.length) % reviews.length)
  }

  return (
    <section id="reviews" className="bw-reviews bw-grain">
      <div className="bw-wrap bw-rev-grid">
        <div>
          <p className="bw-label">{content.label}</p>
          <h2 className="bw-h2">
            {content.heading}{content.heading_accent && <> <em>{content.heading_accent}</em></>}
          </h2>
          <p className="bw-intro">{content.intro}</p>
          <div className="bw-rev-nav" hidden={reviews.length < 2}>
            <span className="num">
              {formatIndex(reviewIndex + 1)} <small>/ {formatIndex(reviews.length)}</small>
            </span>
            <button aria-label="Previous review" className="bw-circ" onClick={() => showReview(-1)} type="button">
              <Icon name="arrowLeft" />
            </button>
            <button aria-label="Next review" className="bw-circ" onClick={() => showReview(1)} type="button">
              <Icon name="arrow" />
            </button>
          </div>
        </div>

        <div className="bw-rev-art">
          <figure className="bw-photo bw-rev-photo">
            <img alt={sectionPhoto.photo.alt} loading="lazy" src={sectionPhoto.photo.src} style={{ objectPosition: sectionPhoto.position }} />
            <SampleTag photo={sectionPhoto.photo} />
          </figure>
          <blockquote aria-live="polite" className="bw-qcard" hidden={!review}>
            <div aria-hidden="true" className="qm">“</div>
            <p>{review?.quote}</p>
            <footer>
              <span aria-hidden="true" className="av">{[...(review?.author ?? '')][0]}</span>
              <div>
                <cite>{review?.author}</cite>
                <small>Client review</small>
              </div>
            </footer>
          </blockquote>
        </div>
      </div>

      <div className="bw-wrap bw-mentions" hidden={notableMentions.length === 0}>
        <p className="bw-label">{content.mentions_label}</p>
        <div className="bw-mention-grid">
          {notableMentions.map((mention, index) => (
            <figure key={index} className="bw-mention">
              <p>{mention.quote}</p>
              <cite>{mention.author}</cite>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

export default Testimonials
