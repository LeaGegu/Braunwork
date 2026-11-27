import { Navigate, Outlet, useLocation } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import { useAuth } from '../auth/useAuth.js'
import { getProtectedRouteDecision } from '../auth/protectedRoutePolicy.js'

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
    return (
      <main aria-busy="true" className="adm-center">
        <div className="adm-loading">
          <img alt="Braunwork — kitchen . closet . vanity" src={logo} />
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
