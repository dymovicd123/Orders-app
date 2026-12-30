// Short non-musical feedback. A blocked audio context must never affect counting.
let audio:AudioContext|undefined
export function scanSignal(ok:boolean){
  try {
    audio??=new AudioContext()
    const ctx=audio
    if(ctx.state==='suspended') void ctx.resume().catch(()=>{})
    const start=ctx.currentTime
    const tone=ctx.createOscillator(), gain=ctx.createGain()
    tone.frequency.value=ok?1040:235
    gain.gain.setValueAtTime(0,start)
    gain.gain.linearRampToValueAtTime(.09,start+.004)
    const end=start+(ok?.055:.18)
    gain.gain.linearRampToValueAtTime(0,end)
    tone.connect(gain).connect(ctx.destination)
    tone.start(start)
    tone.stop(end)
  } catch { /* Visual feedback remains. */ }
}
