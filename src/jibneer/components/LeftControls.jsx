import ControlButton from './ControlButton.jsx'
import VolumeKnob from './VolumeKnob.jsx'

function LeftControls({ actions, powerOff, state, tick, toggleDimmer, knobRotation, turnKnob }) {
  return (
    <>
      <ControlButton action={actions.src} label="Source and power" longAction={powerOff} position={{ left: 95, top: 72, width: 55, height: 28 }} red tick={tick} align="text-left!">
        SRC
      </ControlButton>
      <div className="a sm" style={{ left: 66, top: 106, color: '#ff5a4c' }}>OFF</div>
      <div className="a redl" style={{ left: 84, top: 110, width: 46 }} />
      
      <ControlButton action={actions.ipod} label="ipod / sound retriever" position={{ left: 70, top: 122, width: 68, height: 26 }} red tick={tick}>
        <i>ipod</i>
      </ControlButton>
       <ControlButton className="rounded-full!" action={actions.band} label="Band and equalizer" position={{ left: 104, top: 152, width: 36, height: 26 }} red tick={tick}>
        EQ
      </ControlButton>
      
      <VolumeKnob
        muted={state.muted}
        onPress={actions.mute}
        onTurn={turnKnob}
        rotation={knobRotation}
        volume={state.vol}
      />

      <ControlButton action={actions.search} label="Open track list" position={{ left: 225, top: 60, width: 30, height: 25, zIndex: 6 }} red tick={tick}>
        <svg height="16" viewBox="0 0 16 16" width="16" fill="none" stroke="#ff5a4c" strokeWidth="2">
          <circle cx="6.5" cy="6.5" r="4.5" /><path d="M10 10l5 5" strokeLinecap="round" />
        </svg>
      </ControlButton>
      <ControlButton
        action={actions.disp}
        label="Cycle display; hold to turn display off"
        longAction={actions.displayOff}
        position={{ left: 258, top: 110, width: 35, height: 30, zIndex: 1 }}
        red
        tick={tick}
      >
        DISP
      </ControlButton>
      <ControlButton action={actions.back} label="Back and dimmer" longAction={toggleDimmer} position={{ left: 250, top: 143, width: 30, height: 18, zIndex: 1 }} red tick={tick}>
        <svg height="12" viewBox="0 0 14 12" width="14" fill="none" stroke="#ff5a4c" strokeLinecap="round" strokeWidth="2">
          <path d="M12 1v3a3 3 0 0 1-3 3H2M5 3L2 7l3 3" />
        </svg>
      </ControlButton>
      <div className="a sm" style={{ left: 255, top: 165 }}>DIMMER</div>
    </>
  )
}

export default LeftControls
