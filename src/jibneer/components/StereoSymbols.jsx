function StereoSymbols() {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute" height="0" width="0">
      <defs>
        <symbol id="rep" viewBox="0 0 16 13">
          <path d="M2 6V5a2 2 0 0 1 2-2h8l-2-2M14 7v1a2 2 0 0 1-2 2H4l2 2" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
        </symbol>
        <symbol id="shf" viewBox="0 0 16 13">
          <path d="M1 3h3c4 0 4 7 8 7h2M1 10h3c1.5 0 2.3-1 3-2M9 4c.7-.7 1.5-1 3-1h2M12 1l2 2-2 2M12 8l2 2-2 2" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.4" />
        </symbol>
      </defs>
    </svg>
  )
}

export default StereoSymbols
