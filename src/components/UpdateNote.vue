<script setup>
import { computed, inject, ref } from 'vue'
import { Undo2, CircleCheck } from 'lucide-vue-next'
import { edition } from '../uploads.js'

const props = defineProps({ doc: { type: Object, required: true } })
const kb = inject('kb')
const busy = ref(false)
const problem = ref('')
const restored = computed(() => kb.restored(props.doc))
async function undo() {
  busy.value = true
  problem.value = ''
  try { await kb.undoUpdate(props.doc) }
  catch (error) { problem.value = error.message }
  finally { busy.value = false }
}
</script>

<template>
  <div class="update-note" role="status">
    <CircleCheck/>
    <span v-if="restored">已撤回，《{{ restored.title }}》恢复为 {{ edition(restored) || '原版' }}</span>
    <span v-else>《{{ doc.title }}》已更新，旧版已保留</span>
    <button v-if="!restored" type="button" class="light" :disabled="busy" @click="undo"><Undo2/>{{ busy ? '正在撤回…' : '撤回' }}<i v-if="kb.prototype.value" class="new-tag">新增</i></button>
    <small v-if="problem" class="warn" role="alert">{{ problem }}</small>
  </div>
</template>
