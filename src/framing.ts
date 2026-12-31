// One coordinate system for the shader and pointer gestures. Scale is relative
// to the short edge. Keep the canvas full bleed when the controls take space.
export class Framing {
  x = 0
  y = 0
  scale = 1
  private targetX = 0
  private targetY = 0
  private targetScale = 1

  fit(panel: HTMLElement) {
    this.targetX = this.targetY = 0
    this.targetScale = 1
    if (panel.hidden) return
    const {top,left} = panel.getBoundingClientRect()
    const side = Math.min(innerWidth, innerHeight)
    const below = innerWidth <= innerHeight && top > left
    const free = Math.max(1,(below ? top : left)-14)
    const center = (below ? innerHeight : innerWidth)/2
    this.targetScale = Math.min(1, free/side)
    const delta = Math.min(0,Math.max(free/2,free-side*.47)-center)*2/side
    if (below) this.targetY = -delta
    else this.targetX = delta
  }

  step(seconds: number) {
    const d = Math.abs(this.targetScale - this.scale) + Math.abs(this.targetX - this.x) + Math.abs(this.targetY - this.y)
    if (d === 0) return false
    const alpha = d < .001 || !seconds ? 1 : 1 - Math.exp(-15*seconds)
    this.x += (this.targetX-this.x)*alpha
    this.y += (this.targetY-this.y)*alpha
    this.scale += (this.targetScale-this.scale)*alpha
    return true
  }
}
