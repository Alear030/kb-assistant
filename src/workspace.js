import { computed, reactive, ref } from 'vue'
import { localDocument, suggestions } from './documents.js'
import { library as initialLibrary, samples, parseUpload, draftCard, updateDocument } from './intake.js'
import { demoUploads, sensitive } from './uploads.js'
import { startUpload, answerUpload } from './agentUpload.js'
import { anchor, locate, resolve } from './locate.js'

const demoTitle = ['请假与缺勤判定', '补签申请与时限', '教学活动签到']

export function quoteKey(a) {
  return JSON.stringify([a.doc, a.source_version, a.version, a.sid, a.start, a.end])
}

function turn(question, docs, quotes=[], lastRef) {
  const quote=quotes.at(-1)
  const hits=(quotes.length?quotes:[null]).flatMap(q=>locate(question, docs, { quote:q, prior: lastRef }))
  const refs=Array.from(new Map(hits.map(a=>[quoteKey(a),a])).values())
  const mentioned = ['标准版','甲院'].filter(name => question.includes(name))
  const covered = new Set(refs.map(a => resolve(docs,a)?.doc.scope))
  const missing = docs[0]?.local ? [] : mentioned.filter(name => !covered.has(name))
  return { question, quotes, quote, refs, missing }
}

export function createWorkspace({ pace = 1 } = {}) {
  let counter = 0
  function blank(file = null) {
    return {
      id: ++counter, title: file?.title || '', file, input: '', quotes: [], target: null,
      messages: [], reading: false, focus: false, attachment: null, pending: false, unread: false, problem: ''
    }
  }

  function seeded(i) {
    const item = blank()
    item.seeded=true
    item.title = demoTitle[i]
    item.messages.push(turn(suggestions[i], state.docs))
    return item
  }

  const state = reactive({ sessions: [], removed: [], current: blank(), showLibrary: false,
    docs: initialLibrary(), old: [], uploads: 0, uploading: null, undone: {}, epoch: 0,
    showNav: false, collapse: false, marks: true, serial: 0, error: '', agent:null, connecting:false, pointer:null, remoteDocs:[],catalog:[],loadingLibrary:false })
  let assistant
  function bind(client) { assistant = client }
  const session = computed(() => state.current)
  const demoSource = demoUploads(state)
  const uploads = computed(() => state.agent?.upload ? assistant.uploads : demoSource)
  const canUpload = computed(() => prototype.value || !!state.agent?.upload)
  const refreshLibrary = () => { if (state.agent && state.showLibrary) assistant.catalog() }
  const library = computed(() => session.value.file ? [session.value.file] : state.docs)
  // 旧版只供引用回查，不参与检索
  const everyVersion = computed(() => session.value.file ? [session.value.file] : [...state.docs, ...state.old])
  const prototype = computed(() => !state.agent && !state.connecting && !state.offline)
  const resolveHere = a => resolve(a?.source_version ? state.remoteDocs : everyVersion.value, a)
  const location = computed(() => resolveHere(session.value.target))
  const excerpt = computed(() => resolveHere(session.value.quotes.at(-1)))
  function sessionTitle(item) {
    if (item.messages.length || item.file) return item.title
    const ref=item.target || item.quotes.at(-1)
    const doc=resolve(ref?.source_version ? state.remoteDocs : everyVersion.value,ref)?.doc
    return doc?.title || item.input.trim().slice(0,26) || '新对话'
  }
  const title=computed(()=>session.value.messages.length || session.value.target || session.value.quotes.length || session.value.file
    ? sessionTitle(session.value) : '新对话')
  const search = ref('')
  const listed = computed(() => {
    const words = search.value.toLowerCase().trim().split(/\s+/)
    if (state.agent) return state.catalog.filter(doc=>words.every(word=>doc.title.toLowerCase().includes(word)))
    return state.docs.filter(doc => {
      const info = [doc.title, doc.scope, ...doc.sections.map(s => s.title + ' ' + s.text)].join(' ').toLowerCase()
      return words.every(word => info.includes(word))
    })
  })

  function retain(item) {
    state.sessions = [item, ...state.sessions.filter(s => s.id !== item.id)]
  }

  function switchTo(item) {
    if (!item) return
    if (item.id !== session.value.id) assistant?.leave()
    session.value.problem=''
    if (session.value.input.trim() || session.value.attachment || session.value.quotes.length || session.value.target) {
      if (!state.sessions.some(s => s.id === session.value.id)) retain(session.value)
    }
    state.current = item
    item.unread = false
    state.showNav = false
    state.showLibrary = false
    state.error = ''
    state.serial++
  }

  function newChat() { switchTo(blank()) }

  function searchBody() {
    const term=search.value.trim()
    if (!term || !state.agent) return
    const item=session.value
    if (item.input || item.attachment || item.quotes.length || item.file || item.pending || item.target || item.messages.length) newChat()
    session.value.input='请在知识库正文中查找「'+term+'」，列出相关资料和原文出处。'
    state.showLibrary=false
    state.showNav=false
  }

  function removeSession(id) {
    const index = state.sessions.findIndex(item => item.id === id)
    if (index < 0) return
    const active = session.value.id === id
    if (state.sessions[index].pending) assistant?.stop(state.sessions[index])
    // 先切换，再移除。否则 switchTo 会把含未发输入或引用的会话重新放回列表。
    if (active) newChat()
    const [item] = state.sessions.splice(index, 1)
    state.removed.push({ item, nextId: state.sessions[index]?.id, blankId: active ? session.value.id : null })
  }

  function undoRemoval() {
    // 倒序放回相邻会话之前，保留删除期间新建的会话。
    while (state.removed.length) {
      const { item, nextId, blankId } = state.removed.pop()
      const next = state.sessions.findIndex(s => s.id === nextId)
      state.sessions.splice(next < 0 ? state.sessions.length : next, 0, item)
      const current = session.value
      if (blankId === current.id && !current.messages.length && !current.input && !current.quotes.length && !current.target && !current.title) {
        switchTo(item)
      }
    }
  }

  function forgetRemovals() {
    for (const {item} of state.removed) assistant?.forget(item)
    state.removed = []
  }

  function showSource(target) {
    if (!resolveHere(target)) {
      state.error = '找不到这条引用对应的原文版本，请重新检索。'
      return false
    }
    Object.assign(session.value, { target, reading: true, focus: false })
    state.serial++
    state.showLibrary = state.showNav = false
    state.error = ''
    return true
  }

  function showDocument(doc) {
    if (session.value.file && doc !== session.value.file) newChat()
    if (doc.source_version) return assistant.openLink({doc:doc.id,source_version:doc.source_version})
    showSource(anchor(doc, doc.sections[0]))
  }

  function closeSource() {
    assistant?.leave()
    Object.assign(session.value, { target: null, reading: false, focus: false })
  }

  function cite(target) {
    if (!resolveHere(target)) return false
    if (!isCited(target)) session.value.quotes.push(target)
    session.value.focus = false
    session.value.reading = false
    return true
  }

  function isCited(target) {
    return !!target && session.value.quotes.some(q=>quoteKey(q)===quoteKey(target))
  }

  function importText(name, text) {
    const file = { ...localDocument(name, text, 'local-' + (counter + 1)), raw: text }
    switchTo(blank(file))
    retain(session.value)
    showDocument(session.value.file)
  }

  function send(text = session.value.input, retry=null) {
    const current = session.value
    const question = text.trim()
    if (state.connecting || current.pending || !question) return false
    if (current.undoing) {
      current.problem='正在撤回，完成后再发送。'
      return false
    }
    if (state.offline && !current.file) {
      current.problem='助手服务未连接，未发送问题。'
      return false
    }
    if (prototype.value) {
      const waiting = current.messages.at(-1)?.upload
      if (waiting?.result === 'ask' && answerUpload(context, current, waiting, question)) { current.input = ''; return true }
      if (current.file && /上传|入库|存到知识库|更新到/.test(question)) return uploadByAgent(question, current.file.title, current.file.raw)
    }
    const docs = library.value
    const quotes = (retry?.quotes || current.quotes).slice()
    if (quotes.some(ref=>!resolveHere(ref))) {
      current.problem='有引用已失效，请重新选择原文。'
      return false
    }
    const prior = current.target || current.messages.at(-1)?.refs[0]
    current.pending = true
    current.problem = ''
    if (assistant && state.agent && !current.file) {
      if (!current.messages.length) current.title=current.attachment ? '上传 '+current.attachment.title.slice(0,22) : question.slice(0,26)
      assistant.ask(current,question,quotes,retry?.context)
      if (!retry) {
        current.input=''
        current.quotes=[]
      }
      current.focus=false
      current.reading=false
      retain(current)
      return true
    }
    try {
      const next = turn(question, docs, quotes, prior)
      if (!current.messages.length && !current.file) {
        const sample = suggestions.indexOf(question)
        current.title = demoTitle[sample] || question.slice(0, 26)
        if (state.sessions.some(s => s.id !== current.id && s.title === current.title)) {
          current.title = question.slice(0, 26)
        }
      }
      current.messages.push(next)
      current.input = ''
      current.quotes = []
      current.reading = false
      current.focus = false
      retain(current)
      return true
    } catch {
      current.problem = '本次查找失败，问题和引用已保留。请重新发送。'
      return false
    } finally { current.pending = false }
  }

  // 助手上传：上传工具只返回查重依据，更新、另存还是问人由助手决定。
  const context = { state, pace, retain }
  function uploadByAgent(question, name, text) {
    let file
    try { file = parseUpload(name, text) } catch (error) { session.value.problem = error.message; return false }
    session.value.input = ''
    if (session.value.messages.length || session.value.file || session.value.target) newChat()
    startUpload(context, session.value, question, file)
    return true
  }
  // 连上真实助手时，把文件放进新对话的输入框，用户可改话再发
  async function attachFile(file, confirm = async () => true) {
    try {
      const found = sensitive(file.raw)
      if (found.length && !await confirm(found)) return
      const f = await uploads.value.open(file.title, file.raw)
      const from = session.value
      newChat()
      if (from.file && !from.messages.length) state.sessions = state.sessions.filter(s => s.id !== from.id)
      session.value.attachment = { file: f.file, name: f.name, title: f.title, chars: f.chars, images: f.images, plain: f.plain,
        text: file.raw.length > 16000 ? file.raw.slice(0, 16000) + '\n……（后文省略）' : file.raw }
      session.value.input = '把这份资料上传到知识库。'
    } catch (error) { state.error = error.message }
  }
  const editionKey = d => d.id + '@' + (d.source_version || d.version)
  const restored = doc => state.undone[editionKey(doc)]
  async function undoUpdate(doc) {
    const item = session.value
    let out
    item.undoing = true
    try { out = await uploads.value.undo(doc, item.remoteId) } finally {
      item.undoing = false
      item.problem = ''
    }
    state.undone[editionKey(doc)] = out.document
    if (doc.source_version) {
      // 已打开过的原文同步改状态，不等下次重新读取
      state.remoteDocs = state.remoteDocs.map(d => d.id !== doc.id ? d : { ...d, versions: out.versions,
        ...(d.source_version === doc.source_version ? { status: '已撤回', can_update: false, undo: null } : {}),
        ...(d.source_version === out.document.source_version ? { status: '现行', can_update: out.document.can_update, undo: out.undo } : {}) })
      // 之后每次提问都带上，免得助手照对话里说过的新版内容回答
      if (item.messages.length) item.withdrawn = [...(item.withdrawn || []), { after: item.messages.length, doc: doc.id, title: out.document.title,
        note: '用户已在页面撤回这次更新，旧版恢复为现行，本对话里引自被撤回版本的内容不再有效', withdrawn_version: doc.source_version, current_version: out.document.source_version }]
    }
    refreshLibrary()
    return out.document
  }
  function openUpload(target = null, sample = '', file = null) {
    state.showLibrary = state.showNav = false
    state.uploading = { target, sample, file }
  }

  // 演示预置只创建独立示例会话，不清空用户正在查阅的资料。
  function demo(action) {
    if (action === 'new') { newChat(); return }
    if (action === 'old') {
      restoreLibrary()
      const item = seeded(0), sample = samples.find(s => s.key === 'version'), file = parseUpload(sample.name, sample.text)
      updateDocument(state, 'attendance', file, draftCard(file))
      state.sessions = state.sessions.filter(s => !(s.seeded && s.title === item.title))
      switchTo(item)
      retain(item)
      return
    }
    const [kind, key] = action.split(':')
    if (kind !== action) {
      restoreLibrary()
      const sample = samples.find(s => s.key === key)
      if (kind === 'web') { newChat(); openUpload(null, key) }
      if (kind === 'direct') { newChat(); showDocument(state.docs.find(d => d.id === sample.target)); openUpload(state.docs.find(d => d.id === sample.target), key) }
      if (kind === 'agent') uploadByAgent('把这份资料上传到知识库。', sample.name, sample.text)
      return
    }
    const item = seeded(0)
    switchTo(item)
    retain(session.value)
    if (action === 'ask') return
    const a = session.value.messages[0].refs[0]
    showSource(a)
    if (action === 'quote') {
      const text = resolveHere(a).section.text
      const start = text.indexOf('假期覆盖')
      cite({ ...a, start, end: text.indexOf('。', start) + 1 })
      session.value.input = '这条在甲院也适用吗？'
    }
  }
  function restoreLibrary() {
    state.epoch++
    Object.assign(state, { docs: initialLibrary(), old: [], uploads: 0, uploading: null, undone: {} })
    // 资料恢复后，去掉引用已不存在版本的会话
    const valid = item => item.file || !item.messages.some(m => m.upload) &&
      [...item.messages.flatMap(m => [...m.refs, ...(m.quotes || [])]), ...item.quotes, item.target].every(r => !r || r.source_version || resolve(state.docs, r))
    state.sessions = state.sessions.filter(valid)
    if (!valid(state.current)) state.current = blank()
  }
  function reset() {
    restoreLibrary()
    assistant?.stopAll()
    forgetRemovals()
    state.sessions = [0, 1, 2].map(seeded)
    state.current = blank()
    state.showLibrary = state.showNav = state.collapse = false
    state.error = ''
    state.serial++
  }
  reset()
  return { state, session, location, excerpt, resolveHere, search, listed, switchTo, newChat, bind,
    isCited, title, sessionTitle, searchBody,
    stop:()=>assistant?.stop(), openLink:link=>assistant?.openLink(link),
    removeSession, undoRemoval, forgetRemovals,
    prototype, uploads, canUpload, refreshLibrary, attachFile, openUpload, uploadByAgent, undoUpdate, restored,
    showDocument, showSource, closeSource, send, importText, cite, demo, reset }
}
