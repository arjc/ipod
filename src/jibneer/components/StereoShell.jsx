import LeftControls from './LeftControls.jsx'
import StereoDisplay from './StereoDisplay.jsx'
import StereoSymbols from './StereoSymbols.jsx'
import TransportControls from './TransportControls.jsx'
import UsbPorts from './UsbPorts.jsx'

function StereoShell({
  actions,
  auxFileInputRef,
  canvasRef,
  fileInputRef,
  flash,
  knobRotation,
  marquee,
  marqueeDuration,
  marqueeStartOffset,
  marqueePhase,
  marqueeRef,
  marqueeWindowRef,
  powerOff,
  rotated,
  scale,
  state,
  tick,
  timeRef,
  toggleDimmer,
  turnKnob,
  unitRef,
  wipeText,
}) {
  return (
    <>
      <StereoSymbols />
      <div
        className="relative shrink-0 pointer-events-auto"
        style={{
          width: `${(rotated ? 240 : 780) * scale}px`,
          height: `${(rotated ? 780 : 240) * scale}px`,
        }}
      >
        
        <div
          className={`unit-shell absolute left-1/2 top-1/2 h-[240px] w-[780px] ${!state.on ? 'off' : ''} mode-${state.mode.toLowerCase()} ${state.doff ? 'doff' : ''}`}
          ref={unitRef}
          style={{
            transform: rotated
              ? `translate(-50%, -50%) rotate(90deg) scale(${scale})`
              : `translate(-50%, -50%) scale(${scale})`,
            transformOrigin: 'center center',
          }}
        >
          
          <div className="a face" />
          <div className="a wedge" />

          <LeftControls
            actions={actions}
            knobRotation={knobRotation}
            powerOff={powerOff}
            state={state}
            tick={tick}
            toggleDimmer={toggleDimmer}
            turnKnob={turnKnob}
          />

          <StereoDisplay
            canvasRef={canvasRef}
            marquee={marquee}
            marqueeDuration={marqueeDuration}
            marqueeStartOffset={marqueeStartOffset}
            marqueePhase={marqueePhase}
            marqueeRef={marqueeRef}
            marqueeWindowRef={marqueeWindowRef}
            state={state}
            timeRef={timeRef}
            wipeText={wipeText}
          />
          
          <UsbPorts auxFileInputRef={auxFileInputRef} fileInputRef={fileInputRef} flash={flash} state={state} tick={tick} />
          <TransportControls actions={actions} state={state} tick={tick} />

        </div>


      </div>
    </>
  )
}

export default StereoShell
