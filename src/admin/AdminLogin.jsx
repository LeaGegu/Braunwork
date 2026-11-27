import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import PlanLines from '../components/PlanLines.jsx'
import SampleTag from '../components/SampleTag.jsx'
import { sitePhotos } from '../data/sitePhotos.js'
import { useAuth } from '../auth/useAuth.js'
import { getAdminRedirect } from '../auth/protectedRoutePolicy.js'

const loginPhoto = sitePhotos.darkFacade

function AdminLogin() {
  const { initialized, isAuthenticated, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [showPassword, setShowPassword] = useState(false)
  const [validationErrors, setValidationErrors] = useState({
    email: false,
    password: false,
  })
  const [loginError, setLoginError] = useState(
    location.state?.logoutNotice ?? '',
  )
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (initialized && isAuthenticated) {
      navigate(getAdminRedirect(location.state), { replace: true })
    }
  }, [initialized, isAuthenticated, location.state, navigate])

  const handleSubmit = async (event) => {
    event.preventDefault()
    setLoginError('')
    const emailInvalid = !event.currentTarget.querySelector(
      '#admin-email',
    ).validity.valid
    const passwordInvalid = !event.currentTarget.querySelector(
      '#admin-password',
    ).validity.valid
    setValidationErrors({ email: emailInvalid, password: passwordInvalid })

    if (!event.currentTarget.checkValidity()) {
      event.currentTarget.reportValidity()
      return
    }

    const formData = new FormData(event.currentTarget)
    setIsSubmitting(true)
    try {
      await login(formData.get('email'), formData.get('password'))
      navigate(getAdminRedirect(location.state), { replace: true })
    } catch (error) {
      setLoginError(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const { email: emailInvalid, password: passwordInvalid } = validationErrors

  if (!initialized || isAuthenticated) {
    return (
      <main aria-busy="true" className="adm-center">
        <div className="adm-loading">
          <img alt="Braunwork — kitchen . closet . vanity" src={logo} />
          <p role="status">Checking your session…</p>
        </div>
      </main>
    )
  }

  return (
    <main className="adm-login">
      <aside className="adm-login-art">
        <img alt={loginPhoto.alt} src={loginPhoto.src} />
        <PlanLines />
        <SampleTag className="adm-login-sample" photo={loginPhoto} />
        <div className="capt">
          <p className="adm-crumb">Braunwork staff workspace</p>
          <h2>
            Built on experience.
            <br />
            Driven by systems.
          </h2>
          <p className="tag">Focused on quality</p>
          <p className="sub">
            A dedicated workspace for the people behind every project.
          </p>
        </div>
      </aside>

      <section className="adm-login-panel">
        <div className="adm-lbox">
          <img
            alt="Braunwork — kitchen . closet . vanity"
            className="logo"
            src={logo}
          />
          <p className="adm-crumb">Secure workspace</p>
          <h1>Admin Portal</h1>
          <p className="sub">Sign in to access your Braunwork account.</p>

          <form noValidate onSubmit={handleSubmit}>
            <div>
              <label className="adm-label" htmlFor="admin-email">
                Email address
              </label>
              <input
                aria-describedby={emailInvalid ? 'admin-email-error' : undefined}
                aria-invalid={emailInvalid}
                autoComplete="username"
                className="adm-input"
                id="admin-email"
                name="email"
                placeholder="name@company.com"
                required
                type="email"
              />
              {emailInvalid && (
                <p className="adm-field-error" id="admin-email-error">
                  Enter a valid email address.
                </p>
              )}
            </div>

            <div>
              <label className="adm-label" htmlFor="admin-password">
                Password
              </label>
              <div className="adm-pw">
                <input
                  aria-describedby={
                    passwordInvalid ? 'admin-password-error' : undefined
                  }
                  aria-invalid={passwordInvalid}
                  autoComplete="current-password"
                  className="adm-input"
                  id="admin-password"
                  name="password"
                  placeholder="Enter your password"
                  required
                  type={showPassword ? 'text' : 'password'}
                />
                <button
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((visible) => !visible)}
                  type="button"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              {passwordInvalid && (
                <p className="adm-field-error" id="admin-password-error">
                  Enter your password.
                </p>
              )}
            </div>

            <button
              className="adm-btn adm-btn-bronze"
              disabled={isSubmitting}
              type="submit"
            >
              {isSubmitting ? 'Signing In…' : 'Sign In'}
            </button>

            {loginError && (
              <p
                aria-live="polite"
                className="adm-alert is-error"
                role="alert"
                style={{ marginTop: 0 }}
              >
                {loginError}
              </p>
            )}
          </form>

          <div className="adm-lfoot">
            <Link to="/">Return to the public website</Link>
          </div>
        </div>
      </section>
    </main>
  )
}

export default AdminLogin
