<script setup>
import {onBeforeUnmount, onMounted, ref} from 'vue'

const props = defineProps({demo: {type: String, required: true}})

const loaders = {
  anchored: () => import('../../../examples/preact/src/demos/AnchoredSelect'),
  form: () => import('../../../examples/preact/src/demos/Form'),
  stacked: () => import('../../../examples/preact/src/demos/Stacked'),
}

const host = ref()
let unmount

onMounted(async () => {
  const [{h, render}, mod] = await Promise.all([
    import('preact'),
    loaders[props.demo](),
  ])
  await Promise.all([
    import('sheet-view/base.css'),
    import('sheet-view/theme.css'),
    import('../../../examples/vanilla/demo.css'),
  ])
  const el = host.value
  render(h(mod.Demo, null), el)
  unmount = () => render(null, el)
})

onBeforeUnmount(() => unmount?.())
</script>

<template>
  <ClientOnly><div ref="host" /></ClientOnly>
</template>
