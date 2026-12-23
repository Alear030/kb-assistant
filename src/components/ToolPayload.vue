<script setup>
import { computed, ref, onBeforeUnmount } from 'vue'
import { Copy, Check } from 'lucide-vue-next'
const props=defineProps({label:String,value:{required:true}})
const text=computed(()=>typeof props.value==='string'?props.value:JSON.stringify(props.value,null,2))
const status=ref('')
let timer
async function copy() {
  try {
    await navigator.clipboard.writeText(text.value)
    status.value='已复制'
  } catch { status.value='请手动复制' }
  clearTimeout(timer)
  timer=setTimeout(()=>status.value='',1800)
}
onBeforeUnmount(()=>clearTimeout(timer))
</script>

<template>
  <section class="payload">
    <header>
      <b>{{label}}</b>
      <button type="button" @click="copy" :aria-label="'复制'+label">
        <Check v-if="status==='已复制'"/><Copy v-else/>{{status || '复制'}}
      </button>
    </header>
    <pre tabindex="0" :aria-label="label">{{text}}</pre>
  </section>
</template>

<style scoped>
.payload{border-radius:9px;background:#f8f8fa;min-width:0;border:1px solid #e8e8ec;margin-top:9px}
header,button{display:flex;align-items:center;gap:5px}
header{justify-content:space-between;padding:5px 10px;border-bottom:1px solid var(--line);font-size:12px;color:#53545c}
button{color:#696b74;font-size:12px;padding:2px}
button:hover{color:var(--brand-red)}
button svg.lucide{width:13px;height:13px}
pre{font:12px/1.7 Consolas,monospace;margin:0;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;max-height:min(310px,42vh);color:#33353d;overscroll-behavior:contain;tab-size:2}
</style>
