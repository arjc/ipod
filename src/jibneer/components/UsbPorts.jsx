function UsbPorts({ state, tick, flash, fileInputRef, auxFileInputRef }) {
  return (
    <>
      <button
        aria-label="Load music folder"
        className="a usb-port ml-5"
        id="usb"
        onClick={() => {
          if (state.on) {
            tick(300)
            fileInputRef.current?.click()
          } else flash('')
        }}
        title="USB port: click to load a folder of music"
        type="button"
      >
        <i /><b />
      </button>
      <button
        aria-label="Load one AUX song"
        className="a aux ml-10 mt-4"
        onClick={() => {
          if (state.on) {
            tick(300)
            auxFileInputRef.current?.click()
          } else flash('')
        }}
        title="AUX input: click to load one song"
        type="button"
      />
    </>
  )
}

export default UsbPorts
