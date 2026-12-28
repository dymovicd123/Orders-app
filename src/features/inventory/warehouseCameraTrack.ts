/** Browser camera controls are optional. Keep constraints from the open stream
 * and serialize changes so zoom/torch cannot silently reset autofocus. */
type Range = {min:number; max:number; step?:number}
type CameraCapabilities = MediaTrackCapabilities & {
  zoom?:Range; torch?:boolean; focusMode?:string[]; focusDistance?:Range
}
type CameraSettings = MediaTrackSettings & {
  zoom?:number; torch?:boolean; focusMode?:string; focusDistance?:number
}
type CameraOptions = {zoom?:number; torch?:boolean; focusMode?:string; focusDistance?:number}
type CameraOption = keyof CameraOptions

export function cameraCapabilities(track:MediaStreamTrack):CameraCapabilities {
  try { return track.getCapabilities?.() as CameraCapabilities || {} } catch { return {} }
}
export function cameraSettings(track:MediaStreamTrack):CameraSettings {
  try { return track.getSettings?.() as CameraSettings || {} } catch { return {} }
}
export function usableCameraRange(range:Range|undefined) {
  return range&&Number.isFinite(range.min)&&Number.isFinite(range.max)&&range.max>range.min
    ? {min:range.min,max:range.max,step:Number.isFinite(range.step)&&Number(range.step)>0?Number(range.step):(range.max-range.min)/100}
    : null
}

export class WarehouseCameraTrack {
  readonly capabilities:CameraCapabilities
  private readonly base:MediaTrackConstraints
  private options:CameraOptions={}
  private tail:Promise<unknown>=Promise.resolve()
  readonly track:MediaStreamTrack
  constructor(track:MediaStreamTrack) {
    this.track=track
    this.capabilities=cameraCapabilities(track)
    this.base=track.getConstraints?.()||{}
  }
  /** 'unknown' means the browser accepted an optional request but does not
   * report the actual setting. Never present it as confirmed autofocus. */
  apply(patch:CameraOptions):Promise<'confirmed'|'unknown'> {
    const task=this.tail.catch(()=>{}).then(async()=>{
      if(this.track.readyState!=='live')throw Error('Camera closed')
      const next={...this.options,...patch}
      // A lens distance is only applicable in manual mode.
      if(next.focusMode!=='manual')delete next.focusDistance
      const keys=(Object.keys(next) as CameraOption[]).filter(key=>key!=='focusMode'&&key!=='focusDistance')
      const baseAdvanced=(this.base.advanced||[]).map(set=>{
        const copy={...set} as MediaTrackConstraintSet & CameraOptions
        for(const key of ['zoom','torch','focusMode','focusDistance'] as CameraOption[])delete copy[key]
        return copy
      }).filter(set=>Object.keys(set).length)
      const {advanced:_unused,...base}=this.base
      // Keep optional controls independent so an unsupported torch setting
      // does not cause the entire autofocus request to be ignored.
      const focus=next.focusMode? [{focusMode:next.focusMode,...(next.focusDistance!==undefined?{focusDistance:next.focusDistance}:{})} as MediaTrackConstraintSet]:[]
      const advanced=[...baseAdvanced,...focus,...keys.map(key=>({[key]:next[key]} as MediaTrackConstraintSet))]
      await this.track.applyConstraints({...base,advanced})
      // Advanced sets may be silently ignored; if the actual reported mode
      // is wrong, retry the standardized exact constraint before giving up.
      const reported=cameraSettings(this.track).focusMode
      if(next.focusMode&&reported!==undefined&&reported!==next.focusMode){
        await this.track.applyConstraints({...base,focusMode:{exact:next.focusMode},advanced} as MediaTrackConstraints)
      }
      if(this.track.readyState!=='live')throw Error('Camera closed')
      const actual=cameraSettings(this.track)
      let verified=true
      for(const key of Object.keys(next) as CameraOption[]) {
        const value=actual[key], expected=next[key]
        if(value===undefined){verified=false;continue}
        if(typeof expected==='number'&&typeof value==='number') {
          // Some cameras quantize sliders to their nearest supported step.
          const step=key==='zoom'?this.capabilities.zoom?.step:this.capabilities.focusDistance?.step
          if(Math.abs(value-expected)>Math.max(Number(step)||0,.001)+.000001)throw Error('Camera ignored setting')
        } else if(value!==expected)throw Error('Camera ignored setting')
      }
      this.options=next
      return verified?'confirmed' as const:'unknown' as const
    })
    this.tail=task
    return task
  }
}
