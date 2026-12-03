/**
 * Draws an image with its depth map: the picture is read from a point moved by
 * the pointer, further for near pixels, so it seems to turn as the pointer
 * moves. Replaces the stage's `<img>` while the effect is on; the `<img>` stays
 * in the page (hidden) because the item panel reads its pixels.
 *
 * The maths and the shaders live in `@/utils/parallax`. This file only runs
 * WebGL: two textures, one draw, redrawn while the offset is still easing.
 * `onUnavailable` fires when WebGL, a texture upload (a cross-origin image
 * without CORS throws) or the depth PNG fails, and the stage then shows the
 * plain image again.
 */
import type { DepthMapEntry } from '@/hooks/useDepthMap'
import {
  PARALLAX_FRAGMENT,
  PARALLAX_GRID_SEGMENTS,
  PARALLAX_MAX_SHIFT,
  PARALLAX_VERTEX,
  buildGrid,
  parallaxUvScale,
  pointerToOffset,
  smoothOffset,
  type ParallaxOffset,
} from '@/utils/parallax'
import { useEffect, useRef, type CSSProperties, type JSX } from 'react'

/** Gap to the pointer halves every this many ms. */
const EASE_HALF_LIFE_MS = 70
/** Long side of the drawing buffer, whatever the screen's pixel ratio. */
const MAX_BUFFER_EDGE = 2048
/** Below this gap, to the target and between frames, the easing stops. */
const REST = 0.0005

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader')
  }
  return shader
}

function texture(gl: WebGLRenderingContext, unit: number, source: TexImageSource): WebGLTexture {
  const tex = gl.createTexture()
  if (!tex) throw new Error('texture')
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

export function ParallaxCanvas({
  image,
  depth,
  className,
  style,
  alt,
  onUnavailable,
}: {
  /** The stage's loaded, CORS-readable `<img>`. */
  image: HTMLImageElement
  depth: DepthMapEntry
  className?: string
  style?: CSSProperties
  alt: string
  onUnavailable: () => void
}): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const unavailable = useRef(onUnavailable)
  unavailable.current = onUnavailable

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false })
    if (!gl) {
      unavailable.current()
      return
    }

    let disposed = false
    let ready = false
    let indexCount = 0
    let frame = 0
    let last = 0
    let current: ParallaxOffset = { x: 0, y: 0 }
    let target: ParallaxOffset = { x: 0, y: 0 }
    let uniforms: { offset: WebGLUniformLocation | null } = { offset: null }

    const draw = () => {
      if (!ready) return
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uniforms.offset, current.x, current.y)
      gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0)
    }

    const tick = (now: number) => {
      frame = 0
      current = smoothOffset(current, target, now - last, EASE_HALF_LIFE_MS)
      last = now
      const settled =
        Math.abs(current.x - target.x) < REST && Math.abs(current.y - target.y) < REST
      if (settled) current = target
      draw()
      if (!settled) frame = requestAnimationFrame(tick)
    }
    const run = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      let width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      let height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      const over = Math.max(width, height) / MAX_BUFFER_EDGE
      if (over > 1) {
        width = Math.round(width / over)
        height = Math.round(height / over)
      }
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)

    const point = (event: PointerEvent) => {
      target = pointerToOffset(event.clientX, event.clientY, canvas.getBoundingClientRect())
      run()
    }
    const press = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') canvas.setPointerCapture(event.pointerId)
      point(event)
    }
    const release = () => {
      target = { x: 0, y: 0 }
      run()
    }
    canvas.addEventListener('pointerdown', press)
    canvas.addEventListener('pointermove', point)
    canvas.addEventListener('pointerleave', release)
    canvas.addEventListener('pointerup', release)
    canvas.addEventListener('pointercancel', release)

    ;(async () => {
      try {
        const program = gl.createProgram()
        if (!program) throw new Error('program')
        gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, PARALLAX_VERTEX))
        gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, PARALLAX_FRAGMENT))
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link')
        gl.useProgram(program)

        // The vertex shader reads the depth map, which some old GPUs can't do.
        if (gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 1) throw new Error('vertex textures')

        const grid = buildGrid(PARALLAX_GRID_SEGMENTS)
        indexCount = grid.indices.length
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
        gl.bufferData(gl.ARRAY_BUFFER, grid.positions, gl.STATIC_DRAW)
        const position = gl.getAttribLocation(program, 'aUv')
        gl.enableVertexAttribArray(position)
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.indices, gl.STATIC_DRAW)

        const bitmap = await createImageBitmap(depth.png)
        if (disposed) {
          bitmap.close()
          return
        }
        // Throws a SecurityError for a cross-origin image loaded without CORS.
        texture(gl, 0, image)
        texture(gl, 1, bitmap)
        bitmap.close()

        gl.uniform1i(gl.getUniformLocation(program, 'uImage'), 0)
        gl.uniform1i(gl.getUniformLocation(program, 'uDepth'), 1)
        gl.uniform1f(gl.getUniformLocation(program, 'uMaxShift'), PARALLAX_MAX_SHIFT)
        gl.uniform1f(gl.getUniformLocation(program, 'uScale'), parallaxUvScale())
        uniforms = { offset: gl.getUniformLocation(program, 'uOffset') }
        ready = true
        resize()
      } catch {
        if (!disposed) unavailable.current()
      }
    })()

    return () => {
      disposed = true
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      canvas.removeEventListener('pointerdown', press)
      canvas.removeEventListener('pointermove', point)
      canvas.removeEventListener('pointerleave', release)
      canvas.removeEventListener('pointerup', release)
      canvas.removeEventListener('pointercancel', release)
    }
  }, [image, depth])

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={alt}
      className={className}
      style={{ touchAction: 'none', ...style }}
    />
  )
}
