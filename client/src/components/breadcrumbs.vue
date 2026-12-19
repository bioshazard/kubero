<template>
  <nav class="crumbs" aria-label="Breadcrumb">
    <div v-for="(item, i) in items" :key="i" class="crumb">
      <v-icon v-if="i" icon="mdi-chevron-right" size="18" aria-hidden="true" />
      <component :is="item.disabled ? 'span' : 'router-link'"
                 :to="item.disabled ? undefined : item.to || item.href"
                 :aria-current="item.disabled && i === items.length - 1 ? 'page' : undefined">
        <small v-if="item.title.includes('.')">{{ item.title.split('.')[0] }}</small>
        {{ item.title.slice(item.title.indexOf('.') + 1) }}
      </component>
    </div>
  </nav>
</template>

<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
defineProps<{ items: { title: string, disabled?: boolean, to?: RouteLocationRaw, href?: string }[] }>()
</script>

<style scoped>
.crumbs, .crumb { display: flex; align-items: center; gap: 10px; }
.crumbs { flex-wrap: wrap; row-gap: 0; margin-bottom: 16px; }
.crumb { min-width: 0; max-width: 100%; }
.crumb > :is(a, span) {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 44px;
  overflow-wrap: anywhere;
  line-height: 1.25;
  font-size: 1.1rem;
}
small { font-size: .65rem; text-transform: uppercase; letter-spacing: .06em; opacity: .8; }
@media (max-width: 599.98px) {
  .crumbs, .crumb { column-gap: 4px; }
  .crumbs { margin-bottom: 8px; }
  .crumb > :is(a, span) { font-size: .92rem; }
  .crumb:only-child > :is(a, span) { font-size: 1.2rem; }
  .crumbs:has(.crumb:nth-child(3)) .crumb { flex: 1 1 calc(50% - 4px); }
  .crumb:nth-child(3) .v-icon { display: none; }
}
</style>
