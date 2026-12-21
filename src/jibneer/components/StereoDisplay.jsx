function StereoDisplay({ state, canvasRef, timeRef, marquee, marqueeDuration, marqueeStartOffset, marqueePhase, marqueeRef, marqueeWindowRef, wipeText }) {
  return (
    <>
      <div className="a glass" />
      <div className="a logo" style={{ left: 350, top: 3 }}>Jibneer</div>
      {/* <div className="a sm" style={{ left: 593, top: 62, fontSize: 9, letterSpacing: '.5px', fontWeight: 700 }}>MIXTRAX</div> */}
      <div className="a sm" style={{ left: 700, top: 10, fontSize: 7.5, color: '#cfcfd4' }}>EVR-STDTDTBT</div>
      <div className="a lcd">
        {/* //speana */}
        <div className="lcdc"> 
          <div id="tm" ref={timeRef} />
          <canvas aria-label="Audio spectrum analyzer" height="80" id="spec" ref={canvasRef} width="750" />
          <div id="inds">
            <span className={`ind box${state.sr ? ' on' : ''}`}>S.Rtrv</span>
            <svg className={`ind${state.rep ? ' on' : ''}`} height="12" width="15"><use href="#rep" /></svg>
            <svg className={`ind${state.shuf ? ' on' : ''}`} height="12" width="15"><use href="#shf" /></svg>
          </div>
          <div id="txw" ref={marqueeWindowRef}>
            <span
              id="tx"
              key={marquee}
              ref={marqueeRef}
              style={marqueePhase === 'scrolling' && marqueeDuration
                ? { '--marquee-start': `${marqueeStartOffset}px`, animation: `lcd-scroll ${marqueeDuration}s linear infinite` }
                : marqueePhase === 'positioning'
                  ? { '--marquee-start': `${marqueeStartOffset}px`, animation: 'none', transform: 'translateX(var(--marquee-start))' }
                  : { '--marquee-start': `${marqueeStartOffset}px`, animation: 'none' }}
              className={marqueePhase === 'wipe' ? 'wipe-text' : undefined}
            >
               {marqueePhase === 'wipe' ? wipeText : marquee}
            </span>
          </div>
        </div>
      </div>
      <div className="a gloss" />
    </>
  )
}

export default StereoDisplay
