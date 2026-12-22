<!--
  Mourning mode's hero. Each occasion is its own: change this file and the
  scene, then build with VITE_SPECIAL_MODE=mourning.

   1. The words: in the template below, in Chinese and in English. Check the
      name of the event, the place and the date against the news.
   2. The picture: lib/special/mourningScene.ts, whose header says what to
      change there.
   3. A portrait, for a person: import the photo (assets/special/…) and put
      an <img class="portrait" :src="portrait" alt="their name"> first inside
      .words, with .words as a flex row and about 60% of the hero's height
      for the photo. The page's black and white covers it too.

  Now: the fire at Wang Fuk Court, Tai Po, Hong Kong, 26 November 2025.
-->
<template>
  <section class="mourning-hero">
    <SceneCanvas :create="createMourningScene" />
    <div class="words">
      <p class="line-zh" lang="zh-Hant">沉痛哀悼大埔火災遇難者</p>
      <p class="line-en" lang="en">In memory of those lost in the Tai Po fire</p>
      <p class="place" lang="en">Wang Fuk Court, Hong Kong · 26 November 2025</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import SceneCanvas from './SceneCanvas.vue'
import { createMourningScene } from '../../lib/special/mourningScene'
</script>

<style scoped>
.mourning-hero {
  position: relative;
  height: 100%;
  container-type: size;
}

.words {
  position: absolute;
  top: 13cqh;
  left: 5cqw;
  right: 5cqw;
  color: #f4f4f4;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.75);
  pointer-events: none;
}

.words p {
  margin: 0;
}

/* The header greeting's faces: Song for the Chinese, upright, and the serif. */
.line-zh {
  font-family: 'Songti TC', 'Noto Serif CJK TC', 'Noto Serif TC', 'Source Han Serif TC', PMingLiU, MingLiU, serif;
  font-size: clamp(1.25rem, 3.1cqw, 2.25rem);
  font-weight: 600;
  letter-spacing: 0.12em;
  line-height: 1.3;
}

.line-en {
  padding-top: 0.35em;
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: clamp(0.9375rem, 1.75cqw, 1.3125rem);
  line-height: 1.35;
  color: #dcdcdc;
}

.place {
  padding-top: 0.6em;
  font-size: clamp(0.6875rem, 1.1cqw, 0.8125rem);
  letter-spacing: 0.02em;
  color: #a8a8a8;
}
</style>
