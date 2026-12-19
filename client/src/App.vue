<template>
  <router-view v-if="$route.matched.length" />
  <p v-else>Page not found. <a href="/">Return to Kubero</a></p>
</template>

<style>
a {
  text-decoration: none;
  color: rgba(var(--v-theme-kubero),var(--v-high-emphasis-opacity));
}

</style>