import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { useSitePhotos } from '../components/useSitePhotos.js'

const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI']

function About() {
	const { about } = useSiteContent()
	const [mainPhoto, smallPhoto, visionPhoto, teamPhoto] = useSitePhotos('about')

	return (
		<section id="about" className="bw-about bw-grain">
			<div className="bw-wrap">
				<div className="bw-about-grid">
					<div className="bw-stack">
						<div aria-hidden="true" className="bw-stack-frame" />
						<figure className="bw-photo bw-stack-main">
							<img alt={mainPhoto.photo.alt} loading="lazy" src={mainPhoto.photo.src} style={{ objectPosition: mainPhoto.position }} />
							<SampleTag photo={mainPhoto.photo} />
						</figure>
						<figure className="bw-photo bw-stack-sub">
							<img alt={smallPhoto.photo.alt} loading="lazy" src={smallPhoto.photo.src} style={{ objectPosition: smallPhoto.position }} />
							<SampleTag photo={smallPhoto.photo} />
						</figure>
						<div className="bw-stack-badge">
							<small>{about.badge_label}</small>
							<b>{about.badge_value}</b>
							<span>{about.badge_text}</span>
						</div>
					</div>

					<div>
						<p className="bw-label">{about.label}</p>
						<h2 className="bw-h2">
							{about.heading}{about.heading_accent && <> <em>{about.heading_accent}</em></>}
						</h2>
						{about.motto && <p className="bw-motto">{about.motto}</p>}
						<div className="bw-intro bw-commit">
							{about.intro.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
						</div>
						<ol className="bw-story">
							{about.story.map((point, index) => (
								<li key={index}>
									<span className="yr">{point.marker}</span>
									<div>
										<h3>{point.title}</h3>
										<p>{point.description}</p>
									</div>
								</li>
							))}
						</ol>
					</div>
				</div>

				<div className="bw-vm">
					<article className="bw-vision">
						<img alt={visionPhoto.uploaded ? visionPhoto.photo.alt : ''} loading="lazy" src={visionPhoto.photo.src} style={{ objectPosition: visionPhoto.position }} />
						<SampleTag photo={visionPhoto.photo} />
						<p className="bw-label">{about.vision_label}</p>
						<h3>{about.vision_title}</h3>
						<p>{about.vision_text}</p>
					</article>
					<article className="bw-mission">
						<PlanLines />
						<p className="bw-label">{about.mission_label}</p>
						<h3>{about.mission_title}</h3>
						<p>{about.mission_text}</p>
					</article>
				</div>

				<div className="bw-values" aria-label="Our core values">
					{about.values.map((value, index) => (
						<article key={index}>
							<span className="rn">{numerals[index]}</span>
							<h3>{value.title}</h3>
							<p>{value.description}</p>
						</article>
					))}
				</div>

				<div className="bw-team">
					<div>
						<p className="bw-label">{about.team_label}</p>
						<h3>{about.team_title}</h3>
						<p>{about.team_text}</p>
					</div>
					{teamPhoto ? (
						<figure className="bw-photo bw-team-photo has-photo">
							<img alt={teamPhoto.photo.alt} loading="lazy" src={teamPhoto.photo.src} style={{ objectPosition: teamPhoto.position }} />
						</figure>
					) : (
						<div className="bw-team-photo">
							<Icon name="image" />
							<span>Team photo to be supplied by Braunwork</span>
						</div>
					)}
				</div>
			</div>
		</section>
	)
}

export default About
