import { useRef } from 'react'

function VolumeKnob({ muted, onPress, rotation, onTurn, volume }) {
  const knobRef = useRef(null)
  const dragRef = useRef({ angle: null, moved: 0 })

  const angleForEvent = (event) => {
    const rect = knobRef.current.getBoundingClientRect()
    return Math.atan2(
      event.clientY - rect.top - rect.height / 2,
      event.clientX - rect.left - rect.width / 2,
    ) * 180 / Math.PI
  }

  return (
    <div
      aria-label={`${muted ? 'Unmute' : 'Mute'} audio, volume ${volume}`}
      aria-pressed={muted}
      className="a knob"
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onPress()
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
          event.preventDefault()
          onTurn(9)
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
          event.preventDefault()
          onTurn(-9)
        }
      }}
      onPointerCancel={() => { dragRef.current.angle = null }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        dragRef.current = { angle: angleForEvent(event), moved: 0 }
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current
        if (drag.angle === null) return
        const angle = angleForEvent(event)
        let delta = angle - drag.angle
        if (delta > 180) delta -= 360
        if (delta < -180) delta += 360
        drag.angle = angle
        drag.moved += Math.abs(delta)
        onTurn(delta)
      }}
      onPointerUp={() => {
        const shouldMute = dragRef.current.angle !== null && dragRef.current.moved < 4
        dragRef.current.angle = null
        if (shouldMute) onPress()
      }}
      onWheel={(event) => {
        event.preventDefault()
        onTurn(event.deltaY < 0 ? 9 : -9)
      }}
      ref={knobRef}
      role="button"
      style={{ left: 122, top: 56 }}
      tabIndex={0}
      title={`${muted ? 'Press to unmute' : 'Press to mute'}; rotate to adjust volume`}
    >
      <div className="a ring" />
      <div className="a metal">
        <div className="a rot" style={{ transform: `rotate(${rotation}deg)` }} />
        {/* <div className="a cap" /> */}
        <div className="a sheen" />
      </div>
    </div>
  )
}

export default VolumeKnob
