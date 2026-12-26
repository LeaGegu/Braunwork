import { Navigate, Outlet, useLocation } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import darkLogo from '../assets/brand/braunwork-logo-on-dark.png'
import { useAuth } from '../auth/useAuth.js'
import { getProtectedRouteDecision } from '../auth/protectedRoutePolicy.js'
import { usesDarkLook } from './dashboardNavigation.js'

function ProtectedRoute() {
  const {
    initialized,
    user,
    staffProfile,
  } = useAuth()
  const location = useLocation()
  const decision = getProtectedRouteDecision({
    initialized,
    user,
    staffProfile,
  })

  if (decision === 'loading') {
    // The dark pages wait on a dark screen; every other page as before.
    const isDark = usesDarkLook(location.pathname)
    return (
      <main aria-busy="true" className={`adm-center ${isDark ? 'is-dark' : ''}`}>
        <div className="adm-loading">
          <img alt="Braunwork — kitchen . closet . vanity" src={isDark ? darkLogo : logo} />
          <p role="status">Checking your session…</p>
        </div>
      </main>
    )
  }

  if (decision === 'redirect') {
    return (
      <Navigate
        replace
        state={{ from: location }}
        to="/admin/login"
      />
    )
  }

  return <Outlet />
}

export default ProtectedRoute
