<script setup lang="ts">
const title = 'NODE TRANSIT — Generative Study'
const description =
  '成長するノードを彗星のような白い光跡が巡回する、p5.jsによるジェネラティブ・メディアアート。'
const imageAlt =
  '正三角形格子の白いノードを、彗星のような光跡が巡るNODE TRANSITのプレビュー'

const config = useRuntimeConfig()
const requestUrl = useRequestURL()
const configuredSiteUrl = config.public.siteUrl.trim()
const siteOrigin = new URL(configuredSiteUrl || requestUrl.origin)
const canonicalUrl = new URL(config.app.baseURL, siteOrigin).toString()
const ogImageUrl = new URL('og.png', canonicalUrl).toString()
const assetUrl = (filename: string) => new URL(filename, canonicalUrl).pathname

useHead({
  link: [
    { rel: 'canonical', href: canonicalUrl },
    { rel: 'icon', type: 'image/svg+xml', href: assetUrl('favicon.svg') },
    { rel: 'icon', type: 'image/x-icon', href: assetUrl('favicon.ico') },
    {
      rel: 'icon',
      type: 'image/png',
      sizes: '96x96',
      href: assetUrl('favicon-96x96.png')
    },
    {
      rel: 'apple-touch-icon',
      sizes: '180x180',
      href: assetUrl('apple-touch-icon.png')
    }
  ]
})

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: 'website',
  ogUrl: canonicalUrl,
  ogSiteName: 'NODE TRANSIT',
  ogLocale: 'ja_JP',
  ogImage: ogImageUrl,
  ogImageType: 'image/png',
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: imageAlt,
  twitterCard: 'summary_large_image',
  twitterTitle: title,
  twitterDescription: description,
  twitterImage: ogImageUrl,
  twitterImageAlt: imageAlt
})
</script>

<template>
  <NodeTransitArt />
</template>

<style>
:root {
  color-scheme: dark;
  background: #05070b;
}

html,
body,
#__nuxt {
  width: 100%;
  height: 100%;
  margin: 0;
  overflow: hidden;
}

body {
  background: #05070b;
  font-family: "SFMono-Regular", "SF Mono", "Roboto Mono", ui-monospace,
    monospace;
  -webkit-font-smoothing: antialiased;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

button {
  font: inherit;
}
</style>
