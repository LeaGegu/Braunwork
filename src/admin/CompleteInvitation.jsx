import { useState } from 'react'
import { Link } from 'react-router-dom'
import logo from '../assets/brand/braunwork-logo.png'
import Icon from '../components/Icon.jsx'
import {
  getPasswordRequirements,
  isPasswordValid,
  passwordsMatch,
} from '../../shared/passwordPolicy.js'

function readInvitationAccessToken() {
  const fragment = new URLSearchParams(window.location.hash.slice(1))
  const query = new URLSearchParams(window.location.search)
  const accessToken = fragment.get('access_token') || query.get('access_token')
  const type = fragment.get('type') || query.get('type')
  window.history.replaceState(null, document.title, window.location.pathname)
  return type === 'invite' ? accessToken : null
}

function CompleteInvitation() {
  const [accessToken] = useState(readInvitationAccessToken)
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isComplete, setIsComplete] = useState(false)
  const passwordRequirements = getPasswordRequirements(password)
  const passwordIsValid = isPasswordValid(password)
  const confirmationMatches = passwordsMatch(password, passwordConfirmation)
  const passwordsDoNotMatch = passwordConfirmation.length > 0 &&
    !confirmationMatches

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (!accessToken) {
      setError('This invitation link is invalid or has expired. Ask an administrator to send another invitation.')
      return
    }
    if (!passwordIsValid) {
      setError(
        'Use at least 8 characters, including uppercase and lowercase letters, a number, and a special character.',
      )
      return
    }
    if (!confirmationMatches) {
      setError('The passwords do not match.')
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch('/api/auth/complete-invitation', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password }),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = null
      }

      if (!response.ok || payload?.success !== true) {
        throw new Error(
          typeof payload?.message === 'string'
            ? payload.message
            : 'Unable to set your password right now.',
        )
      }

      setIsComplete(true)
      setPassword('')
      setPasswordConfirmation('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <main className="adm-center">
      <section className="adm-inv-card">
        <Link aria-label="Braunwork Builders Corporation — public website" to="/">
          <img
            alt="Braunwork — kitchen . closet . vanity"
            className="logo"
            src={logo}
          />
        </Link>
        <p className="adm-crumb">Staff account</p>
        <h1>Set your password</h1>
        {isComplete ? (
          <div className="adm-inv-done">
            <p className="sub" role="status">
              Your password is ready. You can now sign in to the staff workspace.
            </p>
            <Link
              className="adm-btn adm-btn-dark"
              style={{ marginTop: '22px' }}
              to="/admin/login"
            >
              Go to sign in
            </Link>
          </div>
        ) : (
          <>
            <p className="sub">
              Choose a password to finish setting up your staff account.
            </p>
            {error && (
              <p className="adm-alert is-error" role="alert">
                {error}
              </p>
            )}
            <form onSubmit={handleSubmit}>
              <label>
                <span className="adm-label">New password</span>
                <input
                  autoComplete="new-password"
                  className="adm-input"
                  maxLength={128}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type="password"
                  value={password}
                />
              </label>
              <ul
                aria-label="Password requirements"
                aria-live="polite"
                className="adm-reqs"
              >
                {passwordRequirements.map((requirement) => (
                  <li
                    className={requirement.isSatisfied ? 'is-ok' : undefined}
                    key={requirement.id}
                  >
                    <span aria-hidden="true" className="adm-dot">
                      {requirement.isSatisfied && <Icon name="check" />}
                    </span>
                    <span>{requirement.label}</span>
                  </li>
                ))}
              </ul>
              <label>
                <span className="adm-label">Confirm password</span>
                <input
                  autoComplete="new-password"
                  className="adm-input"
                  maxLength={128}
                  onChange={(event) => setPasswordConfirmation(event.target.value)}
                  required
                  type="password"
                  value={passwordConfirmation}
                />
              </label>
              <div aria-live="polite" className="adm-match-box">
                {confirmationMatches ? (
                  <p className="adm-match is-ok">
                    <span aria-hidden="true" className="adm-dot">
                      <Icon name="check" />
                    </span>
                    Passwords match
                  </p>
                ) : passwordsDoNotMatch ? (
                  <p className="adm-match">
                    <span aria-hidden="true" className="adm-dot" />
                    Passwords do not match
                  </p>
                ) : null}
              </div>
              {passwordsDoNotMatch && (
                <p className="adm-field-error" role="status" style={{ marginTop: '-10px' }}>
                  The passwords do not match.
                </p>
              )}
              <button
                className="adm-btn adm-btn-dark"
                disabled={isSaving || !passwordIsValid || !confirmationMatches}
                type="submit"
              >
                {isSaving ? 'Saving password…' : 'Set password'}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  )
}

export default CompleteInvitation
