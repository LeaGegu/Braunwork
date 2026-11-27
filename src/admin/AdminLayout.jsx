import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import Icon from '../components/Icon.jsx'
import PlanLines from '../components/PlanLines.jsx'
import { useAuth } from '../auth/useAuth.js'
import { Avatar } from './AdminUi.jsx'
import { getDashboardNavigationGroups } from './dashboardNavigation.js'

function AdminLayout({ children }) {
  const { user, staffProfile, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const displayName = staffProfile.full_name?.trim() || user.email
  const roleLabel = staffProfile.role === 'admin' ? 'Administrator' : 'Staff'
  const groups = getDashboardNavigationGroups(
    staffProfile.role,
    location.pathname,
    staffProfile.can_manage_inquiries,
  )
  const hasPlanned = groups.some((group) => group.items.some((item) => item.planned))

  const handleLogout = async () => {
    if (isLoggingOut) {
      return
    }
    setIsLoggingOut(true)
    try {
      await logout()
      navigate('/admin/login', { replace: true })
    } catch (error) {
      navigate('/admin/login', {
        replace: true,
        state: { logoutNotice: error.message },
      })
    }
  }

  const closeMenu = () => setMenuOpen(false)

  return (
    <div className={`adm-app ${menuOpen ? 'is-menu-open' : ''}`}>
      <aside className="adm-side">
        <PlanLines className="adm-side-plan" />
        <div className="adm-brandrow">
          <Link
            aria-label="Braunwork admin dashboard"
            className="adm-brand"
            onClick={closeMenu}
            to="/admin"
          >
            <img alt="Braunwork — kitchen . closet . vanity" src={logo} />
          </Link>
          <button
            aria-controls="adm-navigation-panel"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close admin menu' : 'Open admin menu'}
            className="adm-menu-btn"
            onClick={() => setMenuOpen((open) => !open)}
            type="button"
          >
            <Icon name={menuOpen ? 'close' : 'menu'} />
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>

        <div className="adm-side-panel" id="adm-navigation-panel">
          <p className="adm-ws">Admin workspace</p>
          <nav aria-label="Admin navigation">
            {groups.map((group) => (
              <div key={group.label}>
                <p className="adm-grp-label">{group.label}</p>
                {group.items.map((item) => (
                  <Link
                    key={item.label}
                    aria-current={item.active ? 'page' : undefined}
                    className={`adm-nav-link ${item.active ? 'is-active' : ''} ${item.planned ? 'is-planned' : ''}`}
                    onClick={closeMenu}
                    to={item.to}
                  >
                    <Icon name={item.icon} />
                    <span>{item.label}</span>
                    {item.planned && <span className="adm-soon">Planned</span>}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          {hasPlanned && (
            <p className="adm-legend">
              “Planned” modules are not built yet. Their pages explain the
              intended purpose.
            </p>
          )}
          <div className="adm-me">
            <div className="adm-me-user">
              <Avatar name={displayName} tone="gold" />
              <div>
                <b title={displayName}>{displayName}</b>
                <small>{roleLabel}</small>
              </div>
            </div>
            <button
              className="adm-logout"
              disabled={isLoggingOut}
              onClick={handleLogout}
              type="button"
            >
              <Icon name="logout" />
              <span>{isLoggingOut ? 'Signing out…' : 'Log out'}</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="adm-main">
        <div className="adm-main-inner">{children}</div>
      </main>
    </div>
  )
}

export default AdminLayout
