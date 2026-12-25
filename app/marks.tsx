export function Brand() {
  return (
    <a className="brand" href="#converter" aria-label="Frameport home">
      <svg viewBox="0 0 36 36" width="34" height="34" fill="currentColor" aria-hidden="true">
        <path d="M2 17 10 4h25L27 17H2Z" />
        <path d="M2 20h23l-7 11H9z" />
      </svg>
      Frameport
    </a>
  )
}

export function FramerMark() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" fill="currentColor">
      <path d="M4 0h16v8h-8zM4 8h8l8 8H4zm0 8h8v8z" />
    </svg>
  )
}

export function OutputMark() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#111" />
      <path fill="white" d="M7 17.2V6.8h1.6l12 14.9-2 .1L8.6 9.7v7.5zm8-10.4h1.6v9.4L15 14.1z" />
    </svg>
  )
}

export function Diagram() {
  return (
    <div className="diagram" aria-hidden="true">
      <span>
        <FramerMark />
      </span>
      <svg viewBox="0 0 100 38" width="92" height="38" fill="none">
        <path
          d="M0 21C30 24 28 3 49 9s0 33-8 17 31-19 55-6"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeDasharray="3 4"
          strokeLinecap="round"
        />
        <path
          d="m90 12 7 9-11 3"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </svg>
      <span>
        <OutputMark />
      </span>
    </div>
  )
}
