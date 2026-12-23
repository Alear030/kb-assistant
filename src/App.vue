<script setup>
import { computed, ref, provide, watch, onMounted, onUnmounted, nextTick, defineAsyncComponent } from 'vue'
import { ConfigProvider, Drawer, Modal, Switch as ASwitch } from 'ant-design-vue'
import { PanelLeft, SquarePen, MessageSquare, Library, Search, ChevronRight, FileText, FlaskConical, X, PanelRightOpen, Trash2, Undo2, FileUp, LoaderCircle, TextSearch } from 'lucide-vue-next'
import Conversation from './components/Conversation.vue'
import Reader from './components/Reader.vue'
import UploadDialog from './components/UploadDialog.vue'
import { steps } from './guide.js'
import { createWorkspace } from './workspace.js'

import { connectAssistant } from './assistant.js'
const DemoGuide=defineAsyncComponent(()=>import('./components/layout/DemoGuide.vue'))
const kb = createWorkspace()
const agent = connectAssistant(kb)
kb.bind(agent)
watch(()=>kb.state.showLibrary,open=>{if(open) agent.catalog()})
const { state, session, location: target, search, listed } = kb
provide('kb', kb)
const compose = ref(null)
const pass = ref('')
function login(){
  const value=pass.value.trim()
  pass.value=''
  if (value && !state.connecting) agent.init(value)
}
const filterBox = ref(null)
const compact = window.matchMedia('(max-width: 970px)')
const narrow = window.matchMedia('(max-width: 699px)')
const tight = ref(compact.matches)
const mobile = ref(narrow.matches)
const reading = computed(() => target.value && (session.value.focus || (mobile.value && session.value.reading)))
const onlyChat = computed(() => !target.value || (mobile.value && !session.value.reading && !session.value.focus))
function resize() {
  tight.value = compact.matches
  mobile.value = narrow.matches
  state.showNav = false
}
function toggleNav() {
  if (tight.value) state.showNav = !state.showNav
  else state.collapse = !state.collapse
}
function focusChat() { nextTick(() => compose.value?.focus()) }
function start() { kb.newChat(); focusChat() }
let removalTimer
watch(() => state.removed.length, count => {
  clearTimeout(removalTimer)
  if (count) removalTimer = setTimeout(kb.forgetRemovals, 8000)
})
function library() {
  state.showNav = false
  search.value = ''
  state.showLibrary = true
}
function keys(e) {
  if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
  if (state.showNav) {state.showNav=false;return}
  if (state.showLibrary || state.uploading || resetOpen.value || e.target.closest?.('.ant-drawer,.ant-modal')) return
  if (session.value.pending) kb.stop()
}
watch(() => state.marks, v => document.body.classList.toggle('hide-new-tags', !v), { immediate: true })
onMounted(() => {
  const demo = location.hash==='#demo' || new URLSearchParams(window.location.search).has('demo')
  if (!demo) {
    state.connecting = true
    agent.init()
  }
  compact.addEventListener('change', resize)
  narrow.addEventListener('change', resize)
  document.addEventListener('keydown', keys)
  if (demo && window.location.hash === '#reading') {
    kb.switchTo(state.sessions[0])
    kb.showSource(session.value.messages[0].refs[0])
  }
})
onUnmounted(() => {
  agent.dispose()
  clearTimeout(removalTimer)
  compact.removeEventListener('change', resize)
  narrow.removeEventListener('change', resize)
  document.removeEventListener('keydown', keys)
})
const resetOpen = ref(false)
</script>

<template>
  <ConfigProvider :theme="{token:{colorPrimary:'#c00',borderRadius:8,fontSize:14}}">
    <main v-if="state.login" class="trial-login">
      <form @submit.prevent="login">
        <div class="brand"><img src="../logo.svg" width="32" height="32" alt="知识库"/>知识库</div>
        <h1>登录知识库</h1>
        <label>口令<input v-model="pass" type="password" autocomplete="off" placeholder="启动时设置的 KB_WEB_PASSWORD" required/></label>
        <p v-if="state.error" role="alert">{{state.error}}</p>
        <button type="submit" :disabled="!pass.trim() || state.connecting">{{state.connecting?'正在连接…':'进入知识库'}}</button>
      </form>
    </main>
    <main v-else class="app" :class="{ 'nav-off': tight || state.collapse || session.focus, 'nav-open': state.showNav }">
      <button v-if="tight && state.showNav" class="veil" aria-label="收起导航" @click="state.showNav=false" />
      <aside class="rail" aria-label="会话导航" :inert="(tight && !state.showNav) || session.focus">
        <div class="brand-line">
          <div class="brand"><img src="../logo.svg" width="32" height="32" alt="知识库" />知识库</div>
          <button class="icon" @click="toggleNav" aria-label="收起侧栏"><PanelLeft /></button>
        </div>
        <div class="nav-main">
          <button class="new" @click="start"><SquarePen />新对话</button>
          <button @click="library"><Library />资料库</button>
        </div>
        <h2>最近会话</h2>
        <nav aria-label="最近会话" v-if="!state.connecting">
          <div v-for="item in state.sessions" :key="item.id" class="session-row" :class="{current:item.id === session.id}">
            <button class="session-open" :aria-current="item.id === session.id ? 'page' : undefined" @click="kb.switchTo(item)">
              <LoaderCircle class="pending-icon" v-if="item.pending" aria-label="回答中"/>
              <span v-else-if="item.unread" class="unread" role="img" aria-label="有新回复"></span>
              <MessageSquare v-else/><span class="ellipsis" :title="kb.sessionTitle(item)">{{ kb.sessionTitle(item) }}</span>
            </button>
            <button class="session-remove" :aria-label="'删除会话「'+kb.sessionTitle(item)+'」'" title="删除会话" @click="kb.removeSession(item.id)"><Trash2 /></button>
          </div>
          <p v-if="!state.sessions.length" class="session-empty quiet">暂无最近会话</p>
        </nav>
        <div v-if="state.agent?.profile" class="profile">
          <span class="avatar">{{ state.agent.profile.display }}</span>
          <span>{{ state.agent.profile.department || state.agent.profile.source }}</span>
          <small v-if="state.agent.profile.department" class="quiet">{{ state.agent.profile.source }}</small>
        </div>
        <div v-else-if="!state.agent && !state.connecting && !state.offline" class="profile">
          <span class="avatar">030</span><span>产品部</span><small class="quiet">示例身份</small>
        </div>
      </aside>
      <div class="work" :class="{ paired:!onlyChat && !reading, solo:reading }">
        <div v-show="!reading" class="chat-pane">
          <div class="bar">
            <button v-if="state.collapse || tight" class="icon" @click="toggleNav" aria-label="展开侧栏"><PanelLeft /></button>
            <img v-if="tight" class="mini-logo" src="../logo.svg" width="27" alt="知识库" />
            <div class="bar-title ellipsis" :title="kb.title.value">{{ kb.title.value }}</div>
            <button v-if="target && mobile" class="light" @click="session.reading=true"><PanelRightOpen />原文</button>
            <div class="prototype-tools">
              <a v-if="state.offline" class="mode" href="/?demo#demo">离线演示</a>
              <span v-else-if="!target || mobile" class="mode" title="当前检索策略"><FlaskConical />{{ state.agent ? state.agent.engine : state.connecting?'正在连接':'本地原型' }}</span>
              <DemoGuide v-if="!state.agent && !state.connecting && !state.offline" title="知识库" :steps="steps" @go="kb.demo" @reset="resetOpen = true">
                <label class="proto-switch"><ASwitch size="small" v-model:checked="state.marks" /> 显示「新增」标记</label>
              </DemoGuide>
            </div>
          </div>
          <Conversation ref="compose" />
        </div>
        <Reader v-if="target" v-show="!onlyChat" :key="session.id" :active="!onlyChat" :mobile="mobile" @compose="focusChat" />
      </div>
      <div v-if="state.error" role="alert" class="alert">{{ state.error }}<button class="icon" aria-label="关闭提示" @click="state.error=''"><X /></button></div>
      <div v-if="state.removed.length" class="session-toast" role="status">
        <span class="ellipsis">{{ state.removed.length === 1 ? '已删除「'+kb.sessionTitle(state.removed[0].item)+'」' : '已删除 '+state.removed.length+' 条会话' }}</span>
        <button @click="kb.undoRemoval"><Undo2 />{{ state.removed.length === 1 ? '撤销' : '全部撤销' }}</button>
      </div>
    </main>
    <div v-if="state.pointer" class="kb-pointer" aria-label="助手指针" :style="{left:state.pointer.x+'px',top:state.pointer.y+'px'}">
      <svg width="23" height="28" viewBox="0 0 23 28"><path d="M2 2L21 16H12L8 25Z" fill="#c00" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>
      <span>助手</span>
    </div>
    <button v-if="state.agent && session.pending && (reading || state.showLibrary)" type="button" class="cancel-agent" @click="kb.stop()">停止操作</button>
    <Drawer v-model:open="state.showLibrary" title="资料库" width="min(460px, 100vw)" @after-open-change="v => v && filterBox?.focus()">
      <button v-if="kb.canUpload.value" class="primary lib-upload" @click="kb.openUpload()"><FileUp/>上传资料<span v-if="kb.prototype.value" class="new-tag">新增</span></button>
      <label class="search-box"><Search/><input ref="filterBox" type="search" aria-label="查找资料" :placeholder="state.agent?'搜索资料名称':'搜索名称、章节或正文'" v-model="search" /></label>
      <button v-if="state.agent && search.trim()" class="search-body" @click="kb.searchBody();focusChat()">
        <TextSearch/><span>在正文中查找「{{search.trim()}}」<small>带入对话，确认后发送</small></span><ChevronRight/>
      </button>
      <div v-if="state.catalogError" role="alert" class="catalog-error">{{state.catalogError}} <button class="light" @click="agent.catalog()">重新加载</button></div>
      <div v-else-if="state.loadingLibrary || listed.length" class="lib-label" aria-live="polite">{{ state.loadingLibrary?'正在读取…':listed.length+' 份'+(state.agent?.library==='baseline'?'':'示例')+'资料' }}</div>
      <button v-for="doc in listed" :key="doc.id" class="doc-row" :data-doc="doc.id" :data-version="doc.source_version" @click="kb.showDocument(doc)">
        <FileText/><span>{{ doc.title }}<small>{{ doc.scope || doc.status }}<template v-if="doc.version"> · v{{ doc.version }}</template><template v-if="!doc.sections && doc.owner"> · {{ doc.owner }} {{ doc.updated }}</template><template v-if="doc.sections"> · {{ doc.sections.length }} 节</template><template v-if="doc.owner"> · {{ doc.owner }} {{ doc.updated }}</template></small><small v-if="doc.note">{{ doc.note }}</small></span><ChevronRight/>
      </button>
      <p v-if="!state.catalogError && !state.loadingLibrary && !listed.length" class="lib-label" role="status">{{state.agent && search.trim()?'没有匹配的资料名称。':'没有匹配的资料，试试其他关键词。'}}</p>
    </Drawer>
    <UploadDialog v-if="kb.canUpload.value"/>
    <Modal v-model:open="resetOpen" title="重置本页演示？" ok-text="重置" cancel-text="取消" @ok="kb.reset(); resetOpen=false">
      本页会话、上传和更新过的资料将恢复到初始状态，原文件不受影响。
    </Modal>
  </ConfigProvider>
</template>
