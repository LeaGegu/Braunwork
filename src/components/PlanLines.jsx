// Decorative architectural floor-plan linework used as a subtle texture.
function PlanLines({ className = '' }) {
  return (
    <svg
      aria-hidden="true"
      className={`bw-plan ${className}`.trim()}
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
      viewBox="0 0 640 420"
    >
      <g fill="none" stroke="currentColor" strokeWidth="1.1">
        <path d="M60 28H580M60 22v12M580 22v12M300 22v12M30 60V380M24 60h12M24 380h12M24 220h12" />
        <rect height="320" width="520" x="60" y="60" />
        <rect height="306" width="506" x="67" y="67" />
        <path d="M300 67V196M300 244V373M67 216H196M244 216H300M300 168H436M484 168H573" />
        <path d="M300 196a48 48 0 0 1-48 48M196 216a48 48 0 0 0 48 48M436 168a48 48 0 0 1 48-48" />
        <path d="M120 60v7M190 60v7M120 63.5h70M400 60v7M470 60v7M400 63.5h70M580 250v-7M580 320v-7M576.5 250v70" />
        <path d="M340 373V310H420M340 340h80" />
        <rect height="40" rx="2" width="96" x="440" y="250" />
        <path d="M484 80h76M484 100h76M484 120h76M484 140h76" />
        <circle cx="160" cy="300" r="34" />
        <path d="M110 300h100M160 250v100" />
      </g>
    </svg>
  )
}

export default PlanLines
