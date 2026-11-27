import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'

const productCategories = [
	{
		title: 'Modular Kitchen',
		description: 'Custom-designed kitchen cabinets and storage solutions made to fit your space.',
		photo: sitePhotos.kitchenBright,
		position: '50% 60%',
	},
	{
		title: 'Closet',
		description: 'Functional and customized closet systems designed for organized living.',
		photo: sitePhotos.closetIsland,
		position: '65% 50%',
	},
	{
		title: 'Vanity',
		description: 'Custom vanity cabinets that combine practical storage and clean design.',
		photo: sitePhotos.vanityFloating,
		position: '62% 50%',
	},
	{
		title: 'Entertainment Cabinet',
		description: 'Built-in entertainment units designed to complement your interior.',
		photo: sitePhotos.tvWall,
		position: '50% 50%',
	},
	{
		title: 'Countertops',
		description: 'Countertop solutions available in solid surface and quartz materials.',
		photo: sitePhotos.countertopDetail,
		position: '50% 72%',
	},
	{
		title: 'Official / Store Installations',
		description: 'Installation solutions for official stores and commercial spaces.',
		photo: sitePhotos.commercialInterior,
		position: '62% 50%',
	},
]

const materialCategories = [
	{
		title: 'System Door Fronts',
		items: [
			'Melamine-faced marine plywood laminate',
			'Glass doors',
			'Lacquered doors (automotive paint)',
			'Aluminum-framed glass doors',
			'Solid wood doors',
		],
	},
	{
		title: 'Cabinet Carcass',
		items: [
			'Melamine marine plywood',
			'High-moisture-resistant material for kitchen durability',
		],
	},
	{
		title: 'Countertop Materials',
		items: [
			'Solid surface',
			'Quartz',
		],
	},
	{
		title: 'Hardware & Accessories',
		items: [
			'Blum German-brand hinges and drawer systems',
			'Wall fixing units',
			'Plinth',
		],
	},
]

// Close-up crops of sample photos that illustrate the listed materials.
const materialSwatches = [
	{ name: 'Solid wood doors', note: 'Door fronts', photo: sitePhotos.kitchenDark, size: '700%', position: '55.8% 20%' },
	{ name: 'Lacquered doors', note: 'Automotive paint finish', photo: sitePhotos.kitchenDark, size: '700%', position: '75.3% 1%' },
	{ name: 'Glass doors', note: 'Door fronts', photo: sitePhotos.kitchenDark, size: '700%', position: '31.2% 33.1%' },
	{ name: 'Melamine laminate', note: 'Marine plywood', photo: sitePhotos.wardrobeGlass, size: '380%', position: '47% 45%' },
	{ name: 'Quartz', note: 'Countertops', photo: sitePhotos.countertopDetail, size: '420%', position: '25% 70%' },
	{ name: 'Solid surface', note: 'Countertops', photo: sitePhotos.vanityWood, size: '360%', position: '30% 66%' },
]

const otherServices = [
	'Interior Design',
	'Renovation',
	'Interior Fit-out',
	'2D & 3D Design Layout and Visualization',
]

const formatIndex = (value) => String(value).padStart(2, '0')

function Services() {
	return (
		<>
			<section id="services" className="bw-services bw-dark bw-grain">
				<PlanLines className="bw-services-plan" />
				<div className="bw-wrap">
					<div className="bw-head">
						<div>
							<p className="bw-label">02 — Services &amp; Solutions</p>
							<h2 className="bw-h2">
								Thoughtful solutions <em>for every space.</em>
							</h2>
						</div>
						<div>
							<p className="bw-intro">
								From custom cabinetry and carefully selected materials to interior
								design and renovation, Braunwork provides practical solutions
								built around your space and needs.
							</p>
							<a className="bw-link" href="#contact">
								Request a consultation
								<Icon name="arrow" />
							</a>
						</div>
					</div>

					<div className="bw-mosaic">
						{productCategories.map((product, index) => (
							<article key={product.title} className={`bw-tile bw-tile-${index + 1}`}>
								<img
									alt={product.photo.alt}
									loading="lazy"
									src={product.photo.src}
									style={{ objectPosition: product.position }}
								/>
								<SampleTag photo={product.photo} />
								<div className="bw-tile-cap">
									<span className="bw-tile-n">{formatIndex(index + 1)}</span>
									<h3>{product.title}</h3>
									<p>{product.description}</p>
									<a className="bw-link" href="#contact">
										Inquire
										<Icon name="arrow" />
									</a>
								</div>
							</article>
						))}
						<div className="bw-tile bw-tile-other">
							<span className="bw-tile-n">Other services</span>
							<ul>
								{otherServices.map((service) => (
									<li key={service}>
										{service}
										<Icon name="arrow" />
									</li>
								))}
							</ul>
						</div>
					</div>

					<div className="bw-cta-band">
						<div>
							<p className="bw-label">Have a project in mind?</p>
							<h3>Let&apos;s discuss your space.</h3>
						</div>
						<a className="bw-btn bw-btn-bronze" href="#contact">
							Get in Touch
							<Icon name="arrow" />
						</a>
					</div>
				</div>
			</section>

			<section id="materials" className="bw-materials bw-grain">
				<div className="bw-wrap">
					<div className="bw-head">
						<div>
							<p className="bw-label">03 — Materials &amp; Specifications</p>
							<h2 className="bw-h2">
								What goes into <em>our work.</em>
							</h2>
						</div>
						<p className="bw-intro">
							Explore the materials, finishes, and hardware options used
							in our cabinetry and interior solutions.
						</p>
					</div>
					<div className="bw-mat-grid">
						<ul className="bw-spec">
							{materialCategories.map((category, index) => (
								<li key={category.title}>
									<span className="n">{formatIndex(index + 1)}</span>
									<div>
										<h3>{category.title}</h3>
										<p>{category.items.join(' · ')}</p>
									</div>
								</li>
							))}
						</ul>
						<div className="bw-swatches">
							{materialSwatches.map((swatch) => (
								<div key={swatch.name} className="bw-sw">
									<div
										aria-hidden="true"
										className="chip"
										style={{
											backgroundImage: `url(${swatch.photo.src})`,
											backgroundSize: swatch.size,
											backgroundPosition: swatch.position,
										}}
									>
										<SampleTag compact photo={swatch.photo} />
									</div>
									<b>{swatch.name}</b>
									<small>{swatch.note}</small>
								</div>
							))}
						</div>
					</div>
				</div>
			</section>
		</>
	)
}

export default Services
