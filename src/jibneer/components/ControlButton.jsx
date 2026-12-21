import { useRef } from 'react'

function ControlButton({ shape, action, label, longAction, position, children, active, red = false, tick, className, align}) {
  const timer = useRef()
  const longPressed = useRef(false)

  const finishPress = (event) => {
    const button = event.currentTarget
    if (!button.classList.contains('down')) return
    button.classList.remove('down')
    clearTimeout(timer.current)
    if (!longPressed.current && event.type === 'pointerup') action()
  }

  return (
    <div className={`a button-glow${red ? ' button-glow-red' : ''} ${className}`} style={position}>
      <button
        aria-label={label}
        className={`${red ? 'rb' : 'bb'}${active ? ' on' : ''}${shape ? ` ${shape}` : ''} ${align}`}
        onPointerCancel={finishPress}
        onPointerDown={(event) => {
          event.preventDefault()
          event.currentTarget.classList.add('down')
          longPressed.current = false
          tick(10)
          if (longAction) {
            timer.current = setTimeout(() => {
              longPressed.current = true
              longAction()
            }, 700)
          }
        }}
        onPointerLeave={finishPress}
        onPointerUp={finishPress}
        style={{ height: '100%', width: '100%' }}
        type="button"
      >
        {children}
      </button>
    </div>
  )
}

export default ControlButton
