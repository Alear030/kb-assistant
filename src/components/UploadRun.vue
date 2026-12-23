<script setup>
import { inject } from 'vue'
import { FileText, LoaderCircle, Check, TriangleAlert, ArrowUpRight } from 'lucide-vue-next'
import { anchor } from '../locate.js'
import UpdateNote from './UpdateNote.vue'
defineProps({ upload: { type: Object, required: true } })
const kb = inject('kb')
const find = t => t && [...kb.state.docs, ...kb.state.old].find(d => d.id === t.doc && d.version === t.version)
const open = doc => kb.showSource(anchor(doc, doc.sections[0]))
</script>

<template>
  <div class="upload-run">
    <template v-for="(s,i) in upload.steps" :key="i">
      <p v-if="s.say">{{ s.say }}</p>
      <div v-else-if="s.reply" class="bubble">{{ s.reply }}</div>
      <div v-else class="tool-step" :class="s.state">
        <div class="tool-name"><LoaderCircle v-if="s.state==='running'" class="pending-icon"/><Check v-else-if="s.state==='done'"/><TriangleAlert v-else/><b>{{ s.tool }}</b><span>{{ s.output || '处理中…' }}</span></div>
        <small>{{ s.input }}</small>
        <dl v-if="s.rows"><template v-for="[k,v] in s.rows" :key="k"><dt>{{ k }}</dt><dd>{{ v }}</dd></template></dl>
      </div>
    </template>
    <button v-if="find(upload.target)" class="source-card" @click="open(find(upload.target))">
      <span class="index"><FileText/></span>
      <span><b>{{ find(upload.target).title }}</b><small>{{ find(upload.target).scope }} · v{{ find(upload.target).version }} · {{ find(upload.target).owner }} {{ find(upload.target).department }}</small></span><ArrowUpRight/>
    </button>
    <UpdateNote v-if="upload.result==='updated' && find(upload.target)" :doc="find(upload.target)"/>
    <div v-if="upload.result==='card'" class="ask-row"><button class="follow" @click="kb.openUpload(null,'',upload.file)">填写资料卡</button></div>
    <div v-if="upload.result==='ask'" class="ask-row">
      <button class="follow" @click="kb.send('另存一份')">另存一份</button><button class="follow" @click="kb.send('先不上传')">先不上传</button>
    </div>
  </div>
</template>
