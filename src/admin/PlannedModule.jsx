import { Link } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { useAuth } from '../auth/useAuth.js'
import AdminLayout from './AdminLayout.jsx'
import { PageHeader } from './AdminUi.jsx'
import { plannedModules } from './plannedModules.js'

function SketchRows({ count, square = false }) {
  return Array.from({ length: count }, (_, index) => (
    <div className="adm-skrow" key={index}>
      <i className={square ? 'sq' : undefined} />
      <div>
        <span className="adm-bar" style={{ width: `${70 - (index % 3) * 12}%` }} />
        <span className="adm-bar" style={{ width: `${44 - (index % 2) * 8}%` }} />
      </div>
    </div>
  ))
}

function LayoutSketch({ type }) {
  if (type === 'cards') {
    return (
      <div className="adm-sk is-three">
        {[62, 55, 68].map((width) => (
          <div className="adm-skcol" key={width}>
            <div className="adm-skimg" />
            <span className="adm-bar" style={{ width: `${width}%` }} />
            <span className="adm-bar" style={{ width: `${width - 20}%` }} />
          </div>
        ))}
      </div>
    )
  }

  if (type === 'editor') {
    return (
      <div className="adm-sk">
        <div className="adm-skcol">
          {[60, 72, 52, 66, 48].map((width, index) => (
            <span className={`adm-bar ${index ? 'gap' : ''}`} key={width} style={{ width: `${width}%` }} />
          ))}
        </div>
        <div className="adm-skcol">
          <div className="adm-skimg" />
          <span className="adm-bar is-head" style={{ width: '40%' }} />
          <span className="adm-bar" style={{ width: '92%' }} />
          <span className="adm-bar" style={{ width: '86%' }} />
          <span className="adm-bar" style={{ width: '58%' }} />
        </div>
      </div>
    )
  }

  if (type === 'settings') {
    return (
      <div className="adm-sk is-narrow">
        <div className="adm-skcol">
          {[70, 55, 62, 48].map((width, index) => (
            <span className={`adm-bar ${index ? 'gap' : ''}`} key={width} style={{ width: `${width}%` }} />
          ))}
        </div>
        <div className="adm-skcol">
          <span className="adm-bar is-head" style={{ width: '30%' }} />
          <SketchRows count={3} square />
        </div>
      </div>
    )
  }

  return (
    <div className="adm-sk">
      <div className="adm-skcol">
        <SketchRows count={4} />
      </div>
      <div className="adm-skcol">
        <span className="adm-bar is-head" style={{ width: '34%' }} />
        <span className="adm-bar" style={{ width: '52%' }} />
        <div className="adm-skgrid">
          <div className="adm-skbox" />
          <div className="adm-skbox" />
          <div className="adm-skbox" />
        </div>
        <span className="adm-bar" style={{ width: '28%' }} />
        <span className="adm-bar" style={{ width: '90%' }} />
        <span className="adm-bar" style={{ width: '84%' }} />
      </div>
    </div>
  )
}

function PlannedModule({ moduleKey }) {
  const { staffProfile } = useAuth()
  const config = plannedModules[moduleKey]
  const isAdmin = staffProfile.role === 'admin'
  const canManageInquiries = isAdmin || staffProfile.can_manage_inquiries === true
  const link = config.today.link
  const showLink = !link.requires ||
    (link.requires === 'admin' ? isAdmin : canManageInquiries)

  return (
    <AdminLayout>
      <p className="adm-notice">
        <Icon name="info" />
        <span>
          <b>Planned module.</b> {config.title} is not built yet. This page
          explains its intended purpose only.
        </span>
      </p>

      <PageHeader
        actions={<span className="adm-tag is-plan">Planned · Coming soon</span>}
        crumb={config.title}
        title={config.heading}
      />

      <section className="adm-planned" aria-label={`${config.title} overview`}>
        <PlanLines />
        <div className="copy">
          <span className="adm-tagp">Planned module · Roadmap phase {config.phase}</span>
          <h2>{config.heroTitle ?? config.title}</h2>
          <p className="nb">Not available yet — nothing on this page works today.</p>
          <p className="d">{config.summary}</p>
        </div>
        <div className="pic">
          <img alt="" src={config.photo.src} />
          <SampleTag photo={config.photo} />
        </div>
      </section>

      <div className="adm-p3">
        <section className="adm-card">
          <h3><Icon name="road" />Intended purpose</h3>
          <ul>
            {config.purpose.map((item) => (
              <li key={item}><Icon name="arrow" />{item}</li>
            ))}
          </ul>
        </section>
        <section className="adm-card">
          <h3><Icon name="question" />To confirm before building</h3>
          <ul>
            {config.questions.map((item) => (
              <li key={item}><Icon name="question" />{item}</li>
            ))}
          </ul>
        </section>
        <section className="adm-card">
          <h3><Icon name="inbox" />Available today</h3>
          <p>{config.today.text}</p>
          {showLink && (
            link.to
              ? <Link className="adm-btn adm-btn-soft adm-btn-sm" to={link.to}>{link.label}</Link>
              : <a className="adm-btn adm-btn-soft adm-btn-sm" href={link.href}>{link.label}</a>
          )}
          <p className="adm-src">Source: project roadmap, phase {config.phase}</p>
        </section>
      </div>

      <section className="adm-card adm-wire" aria-label="Illustrative layout sketch">
        <div className="adm-wire-h">
          <h3>Layout idea</h3>
          <span>Illustrative sketch only · the final layout follows the confirmed requirements</span>
        </div>
        <LayoutSketch type={config.sketch} />
      </section>
      <p className="adm-foot">Braunwork Builders Corporation · Admin workspace</p>
    </AdminLayout>
  )
}

export default PlannedModule
