<template>
  <div class="popup-container">
    <AugmentWinrateOverlay />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import AugmentWinrateOverlay from './AugmentWinrateOverlay.vue'

onMounted(() => document.documentElement.classList.add('champion-overlay-window'))
onBeforeUnmount(() => document.documentElement.classList.remove('champion-overlay-window'))
</script>

<style scoped>
:global(html.champion-overlay-window),
:global(html.champion-overlay-window body) {
  background: transparent;
}

.popup-container {
  width: 100%;
  height: 100%;
  background: transparent;
  padding: 0;
  margin: 0;
  overflow: hidden;
}
</style>
