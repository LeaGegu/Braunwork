import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useSiteContent } from '../components/useSiteContent.js'
import { sitePhotos } from '../data/sitePhotos.js'

// The photo spots are fixed by the layout; titles and descriptions come from
// the Services and Materials content (Website Management), in the same order.
const productPhotos = [
	{ photo: sitePhotos.kitchenBright, position: '50% 60%' },
	{ photo: sitePhotos.closetIsland, position: '65% 50%' },
	{ photo: sitePhotos.vanityFloating, position: '62% 50%' },
	{ photo: sitePhotos.tvWall, position: '50% 50%' },
	{ photo: sitePhotos.countertopDetail, position: '50% 72%' },
	{ photo: sitePhotos.commercialInterior, position: '62% 50%' },
]

// Close-up crops of sample photos that illustrate the listed materials.
const swatchPhotos = [
	{ photo: sitePhotos.kitchenDark, size: '700%', position: '55.8% 20%' },
	{ photo: sitePhotos.kitchenDark, size: '700%', position: '75.3% 1%' },
	{ photo: sitePhotos.kitchenDark, size: '700%', position: '31.2% 33.1%' },
	{ photo: sitePhotos.wardrobeGlass, size: '380%', position: '47% 45%' },
	{ photo: sitePhotos.countertopDetail, size: '420%', position: '25% 70%' },
	{ photo: sitePhotos.vanityWood, size: '360%', position: '30% 66%' },
]

const formatIndex = (value) => String(value).padStart(2, '0')

export function ServicesSection() {
	const { services } = useSiteContent()
	const productCategories = productPhotos.map((spot, index) => ({ ...spot, ...services.products[index] }))

	return (
		<section id="services" className="bw-services bw-dark bw-grain">
			<PlanLines className="bw-services-plan" />
			<div className="bw-wrap">
				<div className="bw-head">
					<div>
						<p className="bw-label">{services.label}</p>
						<h2 className="bw-h2">
							{services.heading}{services.heading_accent && <> <em>{services.heading_accent}</em></>}
						</h2>
					</div>
					<div>
						<p className="bw-intro">{services.intro}</p>
						<a className="bw-link" href="#contact">
							{services.link_label}
							<Icon name="arrow" />
						</a>
					</div>
				</div>

				<div className="bw-mosaic">
					{productCategories.map((product, index) => (
						<article key={index} className={`bw-tile bw-tile-${index + 1}`}>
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
						<span className="bw-tile-n">{services.other_label}</span>
						<ul>
							{services.other_services.map((service) => (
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
						<p className="bw-label">{services.cta_label}</p>
						<h3>{services.cta_title}</h3>
					</div>
					<a className="bw-btn bw-btn-bronze" href="#contact">
						{services.cta_button}
						<Icon name="arrow" />
					</a>
				</div>
			</div>
		</section>
	)
}

export function MaterialsSection() {
	const { materials } = useSiteContent()
	const materialSwatches = swatchPhotos.map((spot, index) => ({ ...spot, ...materials.swatches[index] }))

	return (
		<section id="materials" className="bw-materials bw-grain">
			<div className="bw-wrap">
				<div className="bw-head">
					<div>
						<p className="bw-label">{materials.label}</p>
						<h2 className="bw-h2">
							{materials.heading}{materials.heading_accent && <> <em>{materials.heading_accent}</em></>}
						</h2>
					</div>
					<p className="bw-intro">{materials.intro}</p>
				</div>
				<div className="bw-mat-grid">
					<ul className="bw-spec">
						{materials.categories.map((category, index) => (
							<li key={index}>
								<span className="n">{formatIndex(index + 1)}</span>
								<div>
									<h3>{category.title}</h3>
									<p>{category.items.join(' · ')}</p>
								</div>
							</li>
						))}
					</ul>
					<div className="bw-swatches">
						{materialSwatches.map((swatch, index) => (
							<div key={index} className="bw-sw">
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
