import { useState } from 'react'
import Icon from '../components/Icon.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'

const reviews = [
  {
    author: 'Janice Bartolome',
    quote: '"I saw your work, ang ganda at polido! I will certainly refer to brownworks to my friends! I am so happy and thank you again!"',
  },
  {
    author: 'Patricia Mae Tamayo',
    quote:
      '"I\'m so happy with the FEEL, MOOD, and TONE of my condo. I love my kitchen, dresser, TV console, closet, shoe rack, bed, and bathroom storage — everything I wanted was achieved!\n\nIt\'s the little details that made my heart smile. Thank you for making my new home feel so special and for turning what I envisioned into reality. We are forever grateful that you were the contractor for this project!"',
  },
  {
    author: 'Van Damme',
    quote: '"Sooo good!✨"',
  },
  {
    author: 'Il_lusso',
    quote:
      '"Seeing all the details finally come together makes me appreciate the work of braunwork even more. Grabe, sobrang pulido! Every little request - from the vault, lighting, storage, down to the colors - was thoughtfully executed. They really paid attention to every detail and brought my vision to life. I can\'t wait to show you the finished space."',
  },
]

const notableMentions = [
  {
    author: 'Joycepring',
    quote: '"😍🙌"',
  },
  {
    author: 'Alex Gonzaga',
    quote:
      '"Sobrang good din sila, sobrang bait ng owner and then sobra din yung after service nila, pag meron kang problema nagpapapunta kaagad sila ng mga staff, thank you so much brownwork for giving me the best deal and discount"',
  },
]

const stripQuotes = (text) => text.replace(/^"|"$/g, '')
const formatIndex = (value) => String(value).padStart(2, '0')

function Testimonials() {
  const [activeReview, setActiveReview] = useState(0)
  const review = reviews[activeReview]

  const showReview = (step) => {
    setActiveReview((current) => (current + step + reviews.length) % reviews.length)
  }

  return (
    <section id="reviews" className="bw-reviews bw-grain">
      <div className="bw-wrap bw-rev-grid">
        <div>
          <p className="bw-label">06 — Reviews / Client feedback</p>
          <h2 className="bw-h2">
            What clients say <em>about Braunwork.</em>
          </h2>
          <p className="bw-intro">
            The experiences and feedback shared by clients reflect the care
            and attention that go into every project.
          </p>
          <div className="bw-rev-nav">
            <span className="num">
              {formatIndex(activeReview + 1)} <small>/ {formatIndex(reviews.length)}</small>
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
            <img alt={sitePhotos.livingStone.alt} loading="lazy" src={sitePhotos.livingStone.src} />
            <SampleTag photo={sitePhotos.livingStone} />
          </figure>
          <blockquote aria-live="polite" className="bw-qcard">
            <div aria-hidden="true" className="qm">“</div>
            <p>{stripQuotes(review.quote)}</p>
            <footer>
              <span aria-hidden="true" className="av">{review.author.charAt(0)}</span>
              <div>
                <cite>{review.author}</cite>
                <small>Client review</small>
              </div>
            </footer>
          </blockquote>
        </div>
      </div>

      <div className="bw-wrap bw-mentions">
        <p className="bw-label">Notable mentions</p>
        <div className="bw-mention-grid">
          {notableMentions.map((mention) => (
            <figure key={mention.author} className="bw-mention">
              <p>{stripQuotes(mention.quote)}</p>
              <cite>{mention.author}</cite>
            </figure>
          ))}
        </div>
      </div>
    </section>
  )
}

export default Testimonials
