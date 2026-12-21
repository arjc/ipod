const MODES = ['B', 'C', 'A']

function HeadlightIcon({ mode }) {
  const color = mode === 'B' ? '#ffad0a' : mode === 'C' ? '#38f34a' : '#c6d5e3'

  return (
    <svg
      aria-hidden="true"
      className="headlight-icon"
      fill="none"
      viewBox="0 0 160 90"
    >
      {mode === 'B' && (
        <path d="M22 17v52m-14-14 14 14 14-14" />
      )}
      {mode === 'C' && (
        <path d="M22 69V17M8 31l14-14 14 14" />
      )}
      <path d={mode === 'A' ? 'M12 25h34m-34 18h34m-34 18h34' : 'M53 25h28m-28 18h28m-28 18h28'} />
      <path d="M98 15c25 0 42 11 42 30S123 75 98 75c-7-16-7-44 0-60Z" />
      {mode === 'A' && <path d="M56 10l78 70" />}
      <style>{`
        .headlight-icon path {
          stroke: ${color};
          stroke-linecap: round;
          stroke-linejoin: round;
          stroke-width: 7;
          transition: stroke .25s ease;
        }
      `}</style>
    </svg>
  )
}

function LightModeToggle({ mode, onClick }) {
  const nextMode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]

  return (
    <button
      aria-label={`Lighting mode ${mode}. Press to switch to ${nextMode}`}
      className={`light-mode-toggle light-mode-${mode.toLowerCase()}`}
      onClick={onClick}
      title={`Lighting mode ${mode} — click for mode ${nextMode}`}
      type="button"
    >
      <HeadlightIcon mode={mode} />
    </button>
  )
}

export default LightModeToggle
