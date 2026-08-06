// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  runtimeConfig: {
    public: {
      siteUrl: ''
    }
  },
  app: {
    head: {
      htmlAttrs: { lang: 'ja' },
      meta: [
        { name: 'theme-color', content: '#05070b' }
      ]
    }
  }
})
