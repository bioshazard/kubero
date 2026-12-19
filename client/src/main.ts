/**
 * main.ts
 *
 * Bootstraps Vuetify and other plugins then mounts the App`
 */

// Plugins
import { registerPlugins } from '@/plugins'
import '@/styles/mobile.scss'

// Components
import App from './App.vue'
import router from './router'

// Composables
import { createApp } from 'vue'

const app = createApp(App)
//app.config.performance = true

registerPlugins(app)

// Keep the initial HTML visible until the first lazy-loaded view is ready.
router.isReady().then(
  () => app.mount('#app'),
  (error) => {
    console.error(error)
    const status = document.getElementById('startup')
    if (status) status.textContent = 'Kubero could not load this page.'
  },
)
