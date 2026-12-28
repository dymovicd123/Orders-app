import { BitArray, Code128Reader, type Result } from '@zxing/library'
import { normalizeWarehouseBarcodeInput } from '../../../shared/barcode-hid.ts'

// Thin bars on an LCD can land between pixels. Interpolate the luminance
// BEFORE binarization so their edges need not align to whole camera pixels.
// Sample only a few rows around the guide, never enlarge the full video.
export function readWarehouseRows(width:number, height:number, getRow:(y:number)=>Uint8ClampedArray): Result | null {
  if (width < 180 || height < 16) return null
  const reader = new Code128Reader()
  const gray = new Uint8Array(width)
  const scale = width < 900 ? 4 : 3
  const bits = new BitArray(width*scale)
  for (const offset of [0,-1,1,-2,2,-3,3,-4,4,-5,5,-6,6]) {
    const y = Math.floor(height*(.5+offset*.025))
    const pixels = getRow(y)
    let low=255, high=0, variation=0
    for(let x=0; x<width; x++){
      const i=x*4
      const v=(pixels[i]+2*pixels[i+1]+pixels[i+2])>>2
      gray[x]=v
      if(x)variation+=Math.abs(v-gray[x-1])
      low=Math.min(v,low)
      high=Math.max(v,high)
    }
    if(high-low<36 || variation<2400)continue
    for(const threshold of [low+(high-low)*.63,160,low+(high-low)*.5,low+(high-low)*.74]){
      if(threshold<=low || threshold>=high)continue
      bits.clear()
      for(let x=0; x<width-1; x++){
        const left=gray[x], diff=gray[x+1]-left
        for(let j=0; j<scale; j++)if(left*scale+diff*j<threshold*scale)bits.set(x*scale+j)
      }
      for(let direction=0;direction<2;direction++){
        if(direction)bits.reverse()
        try {
          const result=reader.decodeRow(y,bits)
          if(normalizeWarehouseBarcodeInput(result.getText()))return result
        } catch { /* No complete Code 128 with a valid symbol checksum here. */ }
      }
    }
  }
  return null
}

export function readCameraStrip(canvas:HTMLCanvasElement):Result|null {
  const {width,height}=canvas
  const context=canvas.getContext('2d')
  if(!context||!width||!height)return null
  const top=Math.floor(height*.34), rows=Math.ceil(height*.32)+1
  const rgba=context.getImageData(0,top,width,rows).data
  return readWarehouseRows(width,height,y=>rgba.subarray((y-top)*width*4,(y-top+1)*width*4))
}
