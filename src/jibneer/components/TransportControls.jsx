import ControlButton from './ControlButton.jsx'

function TransportControls({ actions, state, tick }) {
  return (
    <>
      <div className="a sm" style={{ left: 325, top: 170, width: 36, textAlign: 'center', fontSize: 8 }}>TRACK</div>
      <div className="a redl" style={{ left: 293, top: 181, width: 100, height: 1 }} />
      <div className="a lb" style={{ left: 420, top: 168 }}><svg viewBox="0 0 13 11"><path d="M2 8l4.5-5L11 8" fill="none" stroke="#ccc" strokeWidth="1.5" /></svg></div>
      <div className="a lb" style={{ left: 463, top: 167 }}><svg viewBox="0 0 13 11"><path d="M2 3l4.5 5L11 3" fill="none" stroke="#ccc" strokeWidth="1.5" /></svg></div>
      <div className="a lb" style={{ left: 507, top: 168 }}>MIX</div>
      <div className="a lb" style={{ left: 553, top: 166 }}>▶/II</div>
      <div className="a lb" style={{ left: 599, top: 167 }}><svg><use href="#shf" /></svg></div>
      <div className="a lb" style={{ left: 644, top: 167 }}><svg><use href="#rep" /></svg></div>

      <ControlButton shape="poly" action={actions.prev} label="Previous track" position={{ left: 283, top: 185, width: 50 }} tick={tick}>
        <svg viewBox="0 0 24 12"><path d="M12 6L22 0v12zM2 6L12 0v12z" /></svg>
      </ControlButton>
      <ControlButton shape="poly" action={actions.next} label="Next track" position={{ left: 338, top: 185, width: 52 }} tick={tick}>
        <svg viewBox="0 0 24 12"><path d="M12 6L2 0v12zM22 6L12 0v12z" /></svg>
      </ControlButton>
      <ControlButton shape="poly" action={actions.up} label="Seek forward" position={{ left: 397, top: 185, width: 39 }} tick={tick}>1</ControlButton>
      <ControlButton shape="poly" action={actions.down} label="Seek backward" position={{ left: 441, top: 185, width: 37 }} tick={tick}>2</ControlButton>
      <ControlButton shape="poly" action={actions.mix} active={Boolean(state.mix)} label="Toggle Mixtrax" position={{ left: 485, top: 185, width: 38 }} tick={tick}>3</ControlButton>
      <ControlButton shape="poly" action={actions.pp} label="Play or pause" position={{ left: 529, top: 185, width: 39 }} tick={tick}>4</ControlButton>
      <ControlButton shape="poly" action={actions.shuf} active={Boolean(state.shuf)} label="Toggle shuffle" position={{ left: 573, top: 185, width: 40 }} tick={tick}>5</ControlButton>
      <ControlButton shape="poly" action={actions.rep} active={state.rep > 0} label="Cycle repeat" position={{ left: 618, top: 185, width: 40 }} tick={tick}>6</ControlButton>
    </>
  )
}

export default TransportControls
