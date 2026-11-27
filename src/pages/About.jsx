import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'

const storyPoints = [
	{
		marker: '2019',
		title: 'Our Story',
		description:
			'Founded by Harley Julian on July 12, 2019, Braunwork began as a construction company, building its foundation through hands-on experience, craftsmanship, and a commitment to quality.',
	},
	{
		marker: 'Growth',
		title: 'Expanding Our Capabilities',
		description:
			'As the industry evolved during the pandemic, the company expanded into modular cabinetry and built-in solutions. Over the years, it refined its production systems, fabrication processes, and quality standards.',
	},
	{
		marker: 'Today',
		title: 'Building the Next Chapter',
		description:
			'With experience in design, fabrication, and construction, Braunwork now offers modular cabinetry, interior fit-outs, renovations, and complete residential construction.',
	},
]

const coreValues = [
	{
		numeral: 'I',
		title: 'Quality',
		description:
			'We aim to deliver work that reflects care, consistency, and attention to detail.',
	},
	{
		numeral: 'II',
		title: 'Integrity',
		description:
			'We value honesty, accountability, and doing what is right in every project.',
	},
	{
		numeral: 'III',
		title: 'Craftsmanship',
		description:
			'We take pride in the skill, effort, and precision behind the work we do.',
	},
	{
		numeral: 'IV',
		title: 'Continuous Improvement',
		description:
			'We keep learning, refining our processes, and finding better ways to work.',
	},
]

function About() {
	return (
		<section id="about" className="bw-about bw-grain">
			<div className="bw-wrap">
				<div className="bw-about-grid">
					<div className="bw-stack">
						<div aria-hidden="true" className="bw-stack-frame" />
						<figure className="bw-photo bw-stack-main">
							<img alt={sitePhotos.darkFacade.alt} loading="lazy" src={sitePhotos.darkFacade.src} />
							<SampleTag photo={sitePhotos.darkFacade} />
						</figure>
						<figure className="bw-photo bw-stack-sub">
							<img alt={sitePhotos.constructionSite.alt} loading="lazy" src={sitePhotos.constructionSite.src} />
							<SampleTag photo={sitePhotos.constructionSite} />
						</figure>
						<div className="bw-stack-badge">
							<small>Founded</small>
							<b>2019</b>
							<span>Dasmariñas City, Cavite</span>
						</div>
					</div>

					<div>
						<p className="bw-label">01 — About / Our story</p>
						<h2 className="bw-h2">
							Adapt, improve, and <em>build better.</em>
						</h2>
						<p className="bw-motto">
							Built on Experience. Driven by Systems. Focused on Quality.
						</p>
						<div className="bw-intro bw-commit">
							<p>
								From the start, Braunwork has approached every project with a
								practical understanding of how spaces need to function in real life.
							</p>
							<p>
								That same philosophy guides the company today as it continues to
								deliver thoughtful construction, cabinetry, and interior improvements
								with consistency and care.
							</p>
						</div>
						<ol className="bw-story">
							{storyPoints.map((point) => (
								<li key={point.title}>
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
						<img alt="" loading="lazy" src={sitePhotos.bedroomDark.src} />
						<SampleTag photo={sitePhotos.bedroomDark} />
						<p className="bw-label">Where we want to go</p>
						<h3>Our Vision</h3>
						<p>
							To be a trusted name in construction and interior solutions,
							recognized for quality workmanship, thoughtful design, and
							reliable project delivery.
						</p>
					</article>
					<article className="bw-mission">
						<PlanLines />
						<p className="bw-label">What guides our work</p>
						<h3>Our Mission</h3>
						<p>
							To provide practical and well-crafted construction and interior
							solutions through skilled workmanship, organized processes,
							and a commitment to customer satisfaction.
						</p>
					</article>
				</div>

				<div className="bw-values" aria-label="Our core values">
					{coreValues.map((value) => (
						<article key={value.title}>
							<span className="rn">{value.numeral}</span>
							<h3>{value.title}</h3>
							<p>{value.description}</p>
						</article>
					))}
				</div>

				<div className="bw-team">
					<div>
						<p className="bw-label">The people behind the work</p>
						<h3>Meet the Team</h3>
						<p>
							Every project is made possible by the people who bring
							experience, skill, and dedication to the work.
						</p>
					</div>
					<div className="bw-team-photo">
						<Icon name="image" />
						<span>Team photo to be supplied by Braunwork</span>
					</div>
				</div>
			</div>
		</section>
	)
}

export default About
