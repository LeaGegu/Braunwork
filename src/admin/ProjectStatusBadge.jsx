import { projectStatusLabel } from '../../shared/projectSpec.js'

function ProjectStatusBadge({ status }) {
  return (
    <span className="adm-st adm-p-st" data-project-status={status}>
      {projectStatusLabel(status)}
    </span>
  )
}

export default ProjectStatusBadge
