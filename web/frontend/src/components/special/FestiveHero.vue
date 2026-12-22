<template>
  <div class="festive-hero" role="img" :aria-label="words.join(' ')">
    <SceneCanvas v-if="create" :create="create" />
  </div>
</template>

<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'
import SceneCanvas from './SceneCanvas.vue'
import { festiveWords, turnOfYear, yearAnimal, type FestiveMode } from '../../lib/specialMode'
import type { Context, Scene } from '../../lib/special/scene'

const props = defineProps<{ mode: FestiveMode }>()

type Create = (ctx: Context) => Scene

const now = new Date()
const words = festiveWords(props.mode, now)
const comingYear = turnOfYear(now).to

/** Only the day's own scene is downloaded. */
const load: Record<FestiveMode, () => Promise<Create>> = {
  'spring-festival': async () => {
    const { createSpringFestivalScene } = await import('../../lib/special/springFestivalScene')
    return (ctx) => createSpringFestivalScene(ctx, words, yearAnimal(comingYear))
  },
  'dragon-boat': async () => {
    const { createDragonBoatScene } = await import('../../lib/special/dragonBoatScene')
    return (ctx) => createDragonBoatScene(ctx, words)
  },
  'teachers-day': async () => {
    const { createTeachersDayScene } = await import('../../lib/special/teachersDayScene')
    return (ctx) => createTeachersDayScene(ctx, words)
  },
  'mid-autumn': async () => {
    const { createMidAutumnScene } = await import('../../lib/special/midAutumnScene')
    return (ctx) => createMidAutumnScene(ctx, words)
  },
  christmas: async () => {
    const { createChristmasScene } = await import('../../lib/special/christmasScene')
    return (ctx) => createChristmasScene(ctx, words)
  },
  'new-year': async () => {
    const { createNewYearScene } = await import('../../lib/special/newYearScene')
    return (ctx) => createNewYearScene(ctx, words, new Date(comingYear, 0, 1))
  },
}

const create = shallowRef<Create | null>(null)
onMounted(async () => {
  create.value = await load[props.mode]()
})
</script>

<style scoped>
.festive-hero {
  height: 100%;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
</style>
