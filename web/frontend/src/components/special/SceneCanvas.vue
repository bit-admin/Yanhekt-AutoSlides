<template>
  <div
    ref="box"
    class="scene-canvas"
    @pointermove="onMove"
    @pointerleave="scene?.point?.(null, 0)"
    @click="onPress"
  >
    <canvas ref="canvas" aria-hidden="true"></canvas>
  </div>
</template>

<script setup lang="ts">
/** Runs a scene on a canvas that fills its parent. */
import { onMounted, onUnmounted, ref } from 'vue'
import type { Context, Scene } from '../../lib/special/scene'

const props = defineProps<{ create: (ctx: Context) => Scene }>()

const box = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
let ctx: Context | null = null
let scene: Scene | null = null

const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
let onScreen = false
let request = 0
let last = 0

const tick = (at: number) => {
  // A long gap (a hidden tab) must not jump the scene ahead.
  const dt = Math.min(0.05, Math.max(0, (at - last) / 1000))
  last = at
  scene?.frame(dt)
  request = requestAnimationFrame(tick)
}

/** Animate only while it can be seen; Home stays mounted behind other pages. */
const update = () => {
  cancelAnimationFrame(request)
  if (!onScreen || !scene) return
  if (calm.matches) {
    scene.still()
    return
  }
  last = performance.now()
  request = requestAnimationFrame(tick)
}

let width = 0
let height = 0
const fit = () => {
  if (!box.value || !canvas.value || !ctx || !scene) return
  const { clientWidth, clientHeight } = box.value
  if (!clientWidth || !clientHeight || (clientWidth === width && clientHeight === height)) return
  width = clientWidth
  height = clientHeight
  const scale = Math.min(2, window.devicePixelRatio || 1)
  canvas.value.width = Math.round(width * scale)
  canvas.value.height = Math.round(height * scale)
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  scene.resize(width, height, scale)
  update()
}

const place = (event: MouseEvent): [number, number] => {
  const rect = box.value!.getBoundingClientRect()
  return [event.clientX - rect.left, event.clientY - rect.top]
}
const onMove = (event: PointerEvent) => scene?.point?.(...place(event))
const onPress = (event: MouseEvent) => {
  if (!calm.matches) scene?.press?.(...place(event))
}

const resized = new ResizeObserver(fit)
const seen = new IntersectionObserver((entries) => {
  onScreen = entries[entries.length - 1].isIntersecting
  update()
})

onMounted(() => {
  ctx = canvas.value?.getContext('2d') ?? null
  if (!ctx || !box.value) return
  scene = props.create(ctx)
  fit()
  resized.observe(box.value)
  seen.observe(box.value)
  calm.addEventListener('change', update)
})

onUnmounted(() => {
  cancelAnimationFrame(request)
  resized.disconnect()
  seen.disconnect()
  calm.removeEventListener('change', update)
})
</script>

<style scoped>
.scene-canvas {
  height: 100%;
}

.scene-canvas > canvas {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
