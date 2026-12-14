const staffPath = '/api/admin/staff'

async function readResponse(response) {
  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok || payload?.success !== true) {
    const error = new Error(
      typeof payload?.message === 'string'
        ? payload.message
        : 'Unable to complete the staff management request.',
    )
    // Lets callers tell a refusal from an unknown outcome (W1 access switch).
    error.status = typeof response.status === 'number' ? response.status : 0
    throw error
  }

  return payload
}

export async function loadStaffProfiles(request) {
  const payload = await readResponse(await request(staffPath))
  if (!Array.isArray(payload.data)) {
    throw new Error('The staff list response was invalid.')
  }
  return payload.data
}

export async function inviteStaffMember(request, staffMember) {
  const payload = await readResponse(await request(staffPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(staffMember),
  }))
  return payload.data
}

// W1: an admin grants or removes a staff member's website access. The server
// and the database check the actor, the target and the rules again.
export async function setStaffWebsiteAccess(request, userId, enabled) {
  const payload = await readResponse(await request(
    `${staffPath}/${encodeURIComponent(userId)}/website-access`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    },
  ))
  if (typeof payload.data?.can_manage_website !== 'boolean') {
    const error = new Error('The website access response was invalid.')
    error.status = 0
    throw error
  }
  return payload.data
}

// Projects: an admin lets a staff member create and edit projects, or takes
// that away again. The server checks the actor and the target again.
export async function setStaffProjectsAccess(request, userId, enabled) {
  const payload = await readResponse(await request(
    `${staffPath}/${encodeURIComponent(userId)}/projects-access`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    },
  ))
  if (typeof payload.data?.can_manage_projects !== 'boolean') {
    const error = new Error('The project access response was invalid.')
    error.status = 0
    throw error
  }
  return payload.data
}

export async function updateStaffMember(request, userId, changes) {
  const payload = await readResponse(await request(
    `${staffPath}/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    },
  ))
  return payload.data
}
