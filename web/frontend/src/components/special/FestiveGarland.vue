<template>
  <!-- Hangs from the header's lower edge. More swags than any screen needs;
       the box clips them. -->
  <div class="garland" :style="{ '--wire': look.wire }" aria-hidden="true">
    <svg v-for="n in SWAGS" :key="n" class="swag" width="132" height="26" viewBox="0 0 132 26">
      <path class="wire" d="M0 0 Q66 21 132 0" />
      <g v-for="(at, i) in HANGERS" :key="i" :transform="`translate(${at.x} ${at.y}) rotate(${at.tilt})`">
        <g class="light" :style="{ animationDelay: `${-((n * 4 + i) % 7) * 0.45}s`, color: colour(n * 4 + i) }">
          <path class="bulb" :d="SHAPES[look.shapes[i % look.shapes.length]]" />
        </g>
        <rect class="cap" x="-1.6" y="-0.8" width="3.2" height="3.6" rx="0.8" />
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
import type { FestiveMode } from '../../lib/specialMode'

const props = defineProps<{ mode: FestiveMode }>()

const SWAGS = 30
/** Four a swag, on the wire's curve. */
const HANGERS = [
  { x: 16.5, y: 4.6, tilt: 8 },
  { x: 49.5, y: 9.8, tilt: 3 },
  { x: 82.5, y: 9.8, tilt: -3 },
  { x: 115.5, y: 4.6, tilt: -8 },
]

/** Each hangs from 0, 0 and is about 12 tall. */
const SHAPES = {
  bulb: 'M0 2.5 C3.6 4.5 4 8.5 0 13 C-4 8.5 -3.6 4.5 0 2.5Z',
  star: 'M0 2.4 L1.5 6 L5.2 6.3 L2.4 8.7 L3.3 12.4 L0 10.4 L-3.3 12.4 L-2.4 8.7 L-5.2 6.3 L-1.5 6Z',
  lamp: 'M0 2.6 A2.6 2.6 0 0 1 0 7.8 A2.6 2.6 0 0 1 0 2.6Z',
  // A round lantern with its tassel.
  lantern: 'M-2 2.4 H2 V3.2 C6.4 4 6.4 9 2 9.8 V10.6 H0.6 V14 H-0.6 V10.6 H-2 V9.8 C-6.4 9 -6.4 4 -2 3.2Z',
  // A rice dumpling in its leaf.
  dumpling: 'M0 2.2 Q1 2.2 1.6 3.2 L5.6 10 Q6.4 12 4.4 12 H-4.4 Q-6.4 12 -5.6 10 L-1.6 3.2 Q-1 2.2 0 2.2Z',
  pennant: 'M-4.8 2.4 H4.8 L0 13Z',
  moon: 'M0 2.4 A4.6 4.6 0 0 1 0 11.6 A4.6 4.6 0 0 1 0 2.4Z',
} as const

interface Look {
  wire: string
  shapes: (keyof typeof SHAPES)[]
  colours: string[]
}

const LOOKS: Record<FestiveMode, Look> = {
  'spring-festival': { wire: '#b98a2c', shapes: ['lantern', 'lamp'], colours: ['#dc2a22', '#e5a823'] },
  // The festival's five-coloured thread.
  'dragon-boat': { wire: '#2f7d5b', shapes: ['dumpling', 'lamp'], colours: ['#2f8f5e', '#e0483a', '#2f8f5e', '#f0b22f', '#2f8f5e', '#3b7fd0'] },
  'teachers-day': { wire: '#8a6b48', shapes: ['pennant'], colours: ['#e8604c', '#f2b63c', '#3f9c78', '#4a8bd6'] },
  'mid-autumn': { wire: '#6d7f94', shapes: ['moon', 'star'], colours: ['#efb93f', '#e7953a'] },
  christmas: { wire: '#3d5a45', shapes: ['bulb'], colours: ['#ef4136', '#f7b733', '#2fa866', '#3f8cf0', '#f7b733'] },
  'new-year': { wire: '#b98a2c', shapes: ['lamp', 'star'], colours: ['#e5a823'] },
}

const look = LOOKS[props.mode]
const colour = (index: number) => look.colours[index % look.colours.length]
</script>

<style scoped>
.garland {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  display: flex;
  height: 26px;
  overflow: hidden;
  pointer-events: none;
}

.swag {
  flex: none;
}

.wire {
  fill: none;
  stroke: var(--wire);
  stroke-width: 1.2;
}

.cap {
  fill: var(--wire);
}

.bulb {
  fill: currentColor;
}

.light {
  filter: drop-shadow(0 0 3px currentColor);
  animation: twinkle 3.15s ease-in-out infinite;
}

@keyframes twinkle {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}

@media (prefers-reduced-motion: reduce) {
  .light {
    animation: none;
  }
}
</style>
