<script setup>
import { computed, inject, ref, watch } from 'vue'
import { Modal, Select as ASelect } from 'ant-design-vue'
import { FileUp, FileText, LoaderCircle, TriangleAlert, CircleCheck, X, Plus, ArrowUpRight } from 'lucide-vue-next'
import { samples } from '../intake.js'
import { cardProblems, edition, sensitive } from '../uploads.js'
import UpdateNote from './UpdateNote.vue'

const kb = inject('kb')
const { state } = kb
const api = computed(() => kb.uploads.value)
const stage = ref('pick')
const file = ref(null)
const card = ref(null)
const result = ref(null)
const done = ref(null)
const chosen = ref(0)
const problem = ref('')
const drafting = ref(false)
const saving = ref(false)
const note = ref('')
const ask = ref(null)
const picker = ref(null)
const over = ref(false)
let attempt = 0, run = 0

const target = computed(() => state.uploading?.target)
const similar = computed(() => result.value?.similar?.[chosen.value])
const changes = computed(() => similar.value?.changes || { total: 0, items: [] })
const problems = computed(() => card.value ? [!card.value.class && '请选择分类', ...cardProblems(card.value)].filter(Boolean) : [])
const options = list => list.map(value => ({ value, label: value }))
const heading = computed(() => target.value ? '上传新版' : '上传资料')
const about = d => [d.scope, edition(d), [d.owner, d.department].filter(Boolean).join(' '), d.version && d.updated].filter(Boolean).join(' · ')
const percent = v => v >= .995 && v < 1 ? '99%' : Math.round(v * 100) + '%'
const shown = computed(() => samples.filter(s => !target.value || s.target === target.value.id || s.verdict?.target === target.value.id || (s.key === 'same' && target.value.id === 'attendance')))

watch(() => state.uploading, value => {
  if (!value) return
  again()
  const from = samples.find(s => s.key === value.sample) || value.file
  if (from) take(from.name, from.text)
}, { immediate: true })

function again() {
  run++
  attempt = chosen.value = 0
  stage.value = 'pick'
  file.value = card.value = result.value = done.value = null
  problem.value = note.value = ''
  saving.value = drafting.value = false
}
function take(name, text) {
  problem.value = ''
  const found = api.value.real ? sensitive(text) : []
  if (found.length) {
    ask.value = { title: '文件里疑似有' + found.join('、'), ok: '继续上传', text: '继续后，正文会发送给查重和起草资料卡的外部模型。', run: () => load(name, text) }
  } else load(name, text)
}
async function load(name, text) {
  const mark = run
  try {
    const f = await api.value.open(name, text)
    if (mark !== run) return
    file.value = f
    attempt = 0
    card.value = { class: undefined, types: [], system: [], customer: [], summary: '', points: ['', '', ''] }
    stage.value = 'card'
    drafting.value = true
    const c = await api.value.draft(f)
    if (mark === run) card.value = { system: [], customer: [], ...c }
  } catch (error) { if (mark === run) problem.value = error.message }
  finally { if (mark === run) drafting.value = false }
}
async function read(f) {
  over.value = false
  if (!f) return
  if (!/\.(md|markdown)$/i.test(f.name)) { problem.value = '目前支持 Markdown 文件，请选择 .md 文件。'; return }
  if (f.size > 2 * 1024 * 1024) { problem.value = '文件超过 2 MB，请拆分后上传。'; return }
  const mark = run
  try { const text = await f.text(); if (mark === run) take(f.name, text) }
  catch { problem.value = '文件读取失败，请确认文件仍然可用。' }
}
function pick(e) { read(e.target.files[0]); e.target.value = '' }

async function submit() {
  const mark = run
  stage.value = 'checking'
  problem.value = ''
  attempt++
  try {
    const found = await api.value.submit(file.value, card.value, target.value, attempt)
    if (mark !== run) return
    result.value = found
    chosen.value = 0
    if (found.document) finish(found.document, 'saved')
    else stage.value = 'blocked'
  } catch (error) {
    if (mark !== run) return
    problem.value = error.message
    stage.value = 'card'
  }
}
function finish(doc, kind) {
  done.value = { doc, kind }
  stage.value = 'done'
  kb.refreshLibrary()
}
async function commit(work, kind) {
  const mark = run
  saving.value = true
  problem.value = ''
  try { const doc = await work(); if (mark === run) finish(doc, kind) }
  catch (error) { if (mark === run) problem.value = error.message }
  finally { if (mark === run) saving.value = false }
}
function update() {
  const doc = similar.value
  ask.value = {
    title: '更新这份资料？', ok: '更新',
    text: `《${doc.title}》${edition(doc)}将标为已被取代，不再被检索到。引用过它的回答仍能打开原文。`,
    run: () => commit(() => api.value.update(result.value, doc, file.value, card.value), 'updated')
  }
}
function save() {
  const text = note.value.trim()
  if (text) commit(() => api.value.save(result.value, text, file.value, card.value), 'saved')
}
function close() {
  if (saving.value) return
  if (stage.value === 'pick' || stage.value === 'done' || (stage.value === 'blocked' && ['same', 'outdated'].includes(result.value.relation))) { shut(); return }
  ask.value = stage.value === 'checking'
    ? { title: '关闭上传窗口？', ok: '关闭', text: '查重仍会继续，没有相近资料时会直接入库，可在资料库查看。', run: shut }
    : { title: '放弃这次上传？', ok: '放弃', text: '文件尚未入库，已填写的资料卡不会保留。', run: shut }
}
function shut() { run++; state.uploading = null }
function confirm() { const go = ask.value.run; ask.value = null; go() }
function view(doc) { shut(); if (kb.session.value.file) kb.newChat(); kb.showDocument(doc) }
</script>

<template>
  <Modal :open="!!state.uploading" :title="heading" width="min(720px, calc(100vw - 24px))" :footer="null" :mask-closable="false" wrap-class-name="upload-modal" @cancel="close">
    <div v-if="target" class="up-target"><FileText/><span class="ellipsis">{{ target.title }}</span><small>现行 {{ edition(target) }}</small></div>

    <template v-if="stage==='pick'">
      <button class="drop" :class="{over}" @click="picker.click()" @dragover.prevent="over=true" @dragleave="over=false" @drop.prevent="read($event.dataTransfer.files[0])">
        <FileUp/><b>选择或拖入 Markdown 文件</b><small>.md，2 MB 以内</small>
      </button>
      <input ref="picker" type="file" accept=".md,.markdown" hidden @change="pick"/>
      <p v-if="problem" class="warn" role="alert">{{ problem }}</p>
      <div v-if="!api.real" class="sample-files">
        <div class="quiet">示例文件</div>
        <button v-for="s in shown" :key="s.key" @click="take(s.name,s.text)">
          <FileText/><span>{{ s.name }}<small>{{ s.hint }}</small></span>
        </button>
      </div>
    </template>

    <template v-else-if="stage==='card'">
      <div class="up-file"><FileText/><span><b>{{ file.title }}</b><small>{{ [file.name,file.scope,file.version && 'v'+file.version,file.count+' 节',file.chars+' 字'].filter(Boolean).join(' · ') }}</small></span>
        <button class="light" @click="again">重新选择</button></div>
      <div v-if="file.images.length" class="up-note"><TriangleAlert/><div><b>{{ file.images.length }} 张图片是本机路径，入库后无法显示</b><small v-for="i in file.images.slice(0,5)" :key="i.path">{{ i.alt }} · {{ i.path }}</small></div></div>
      <div v-if="file.plain" class="up-note"><TriangleAlert/><div><b>全文没有标题，将{{ file.count>1 ? '按长度分成 '+file.count+' 节' : '作为一节' }}入库</b><small>检索无法定位到具体章节</small></div></div>
      <div v-if="drafting" class="up-wait" role="status"><LoaderCircle class="pending-icon"/>正在起草资料卡…</div>
      <template v-else>
        <p v-if="problem" class="warn" role="alert">{{ problem }}</p>
        <div class="up-grid">
          <label>分类<ASelect v-model:value="card.class" :options="options(api.classes)" placeholder="请选择"/></label>
          <label>类型<ASelect v-model:value="card.types" mode="multiple" :options="options(api.types)" placeholder="选择 1–2 个"/></label>
          <template v-if="api.real">
            <label>系统<ASelect v-model:value="card.system" mode="tags" :options="options(['进修系统','教学活动','费用系统'])" placeholder="选填"/></label>
            <label>适用范围<ASelect v-model:value="card.customer" mode="tags" :open="false" placeholder="选填，输入后回车"/></label>
          </template>
        </div>
        <label class="up-field"><span>概述<small :class="{warn:card.summary.trim().length<150 || card.summary.trim().length>200}">{{ card.summary.trim().length }} / 150–200 字</small></span>
          <textarea v-model="card.summary" rows="5"/></label>
        <div class="up-field"><span>分论点<small>3–5 条</small></span>
          <div v-for="(p,i) in card.points" :key="i" class="up-point"><input v-model="card.points[i]" :aria-label="'分论点 '+(i+1)"/><button class="icon" :aria-label="'删除分论点 '+(i+1)" @click="card.points.splice(i,1)"><X/></button></div>
          <button v-if="card.points.length<5" class="light" @click="card.points.push('')"><Plus/>添加一条</button>
        </div>
        <footer class="up-actions"><span v-if="problems.length" class="warn">{{ problems[0] }}</span><button class="light" @click="close">取消</button><button class="primary" :disabled="!!problems.length" @click="submit">上传</button></footer>
      </template>
    </template>

    <div v-else-if="stage==='checking'" class="up-wait" role="status"><LoaderCircle class="pending-icon"/>正在查重…</div>

    <template v-else-if="stage==='blocked'">
      <template v-if="result.relation==='failed'">
        <div class="up-head"><TriangleAlert/><div><b>查重没有返回结果，资料尚未入库</b></div></div>
        <footer class="up-actions"><button class="light" @click="close">取消</button><button class="primary" @click="submit">重新查重</button></footer>
      </template>
      <template v-else-if="result.relation!=='version'">
        <div class="up-head"><TriangleAlert/><div><b>{{ result.relation==='same' ? '上传失败，库里已有内容一致的资料' : '上传失败，这份内容与已被取代的旧版'+(result.version?' v'+result.version:'')+' 一致' }}</b></div></div>
        <div class="up-similar"><FileText/><span><b>{{ similar.title }}</b><small>{{ about(similar) }}</small></span></div>
        <footer class="up-actions"><button class="light" @click="again">重新选择</button><button class="primary" @click="view(similar)">查看已有资料</button></footer>
      </template>
      <template v-else>
        <template v-if="!result.chosen">
          <div class="up-head"><TriangleAlert/><div><b>库里已有相近的资料，尚未入库</b></div></div>
          <button v-for="(row,i) in result.similar" :key="row.id" class="up-similar" :class="{picked:result.similar.length>1 && i===chosen}" :aria-pressed="i===chosen" @click="chosen=i"><FileText/><span><b>{{ row.title }}</b><small>{{ about(row) }}</small></span>
            <span class="up-rel">{{ row.label }}<small>把握 {{ percent(row.confidence) }}</small></span></button>
        </template>
        <div class="up-diff">
          <div class="quiet">与现行版的不同 · {{ changes.total }} 处<template v-if="changes.total>changes.items.length">，列出前 {{ changes.items.length }} 处</template><template v-if="changes.kept!=null"> · 原有内容保留 {{ Math.round(changes.kept*100) }}%</template></div>
          <div v-for="(c,i) in changes.items" :key="i" class="change"><b><i :class="{add:c.type==='新增',del:c.type==='删除'}">{{ c.type }}</i>{{ c.title }}</b>
            <p v-if="c.before" class="before">{{ c.before }}</p><p v-if="c.after" class="after">{{ c.after }}</p></div>
        </div>
        <label v-if="!result.chosen" class="up-field"><span>另存时，与《{{ similar.title }}》的区别</span><input v-model="note" maxlength="60" placeholder="例如：供授课教师使用"/></label>
        <p v-if="problem" class="warn" role="alert">{{ problem }}</p>
        <footer class="up-actions">
          <span v-if="saving" class="quiet">正在入库…</span>
          <span v-else-if="!similar.can_update" class="quiet">{{ similar.owner ? '由'+similar.owner+'上传，' : '' }}你不能更新这份资料</span>
          <button class="light" :disabled="saving" @click="close">取消</button>
          <button v-if="!result.chosen" class="outline" :disabled="!note.trim() || saving" @click="save">另存为新资料</button>
          <button v-if="similar.can_update" class="primary" :disabled="saving" @click="update">{{ file.version ? '更新到 v'+(result.next || file.version) : '更新这份资料' }}</button>
        </footer>
      </template>
    </template>

    <template v-else>
      <UpdateNote v-if="done.kind==='updated'" :doc="done.doc"/>
      <div v-else class="up-head ok"><CircleCheck/><div><b>已入库</b><small>{{ done.doc.title }} · {{ done.doc.sections.length ?? done.doc.sections }} 节</small></div></div>
      <template v-if="done.kind==='saved' && ['contained','distinct'].includes(result.relation)">
        <button v-for="row in result.similar" :key="row.id" class="up-similar" @click="view(row)">
          <FileText/><span><b>{{ row.title }}</b><small>{{ row.label }}</small></span><ArrowUpRight/></button>
      </template>
      <footer class="up-actions"><button v-if="!target" class="light" @click="again">继续上传</button><button class="primary" @click="view(kb.restored(done.doc) || done.doc)">查看资料</button></footer>
    </template>
  </Modal>
  <Modal :open="!!ask" :title="ask?.title" :ok-text="ask?.ok" cancel-text="取消" :z-index="1100" @ok="confirm" @cancel="ask=null">{{ ask?.text }}</Modal>
</template>
