import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspace } from '../src/workspace.js'
import { anchor } from '../src/locate.js'
import { documents } from '../src/documents.js'
import { acceptActivity,createActivity } from '../src/activity.js'
import { groupsOf, currentLabel, failureLabel, resultLabel } from '../src/progress.js'

const a=anchor(documents[0],documents[0].sections[1])
const b=anchor(documents[1],documents[1].sections[1])

test('标题跟随当前资料，取消阅读仍能带着两段原文提问，重复引用不新增',()=>{
  const kb=createWorkspace()
  kb.showSource(a)
  kb.cite(a)
  kb.session.value.input='请核对差别'
  kb.showSource(b)
  assert.equal(kb.title.value,documents[1].title)
  kb.cite(b)
  kb.cite({...a})
  kb.closeSource()
  assert.deepEqual(kb.session.value.quotes,[a,b])
  assert.equal(kb.session.value.input,'请核对差别')
  kb.send()
  const turn=kb.session.value.messages[0]
  assert.deepEqual(turn.quotes,[a,b])
  assert.equal(kb.session.value.quotes.length,0)
  kb.showSource(turn.quotes[0])
  assert.equal(kb.location.value.doc.title,documents[0].title)
})
test('转入正文查找不发送、不覆盖草稿、引用和当前对话',()=>{
  const kb=createWorkspace()
  kb.state.agent={library:'demo'}
  const original=kb.session.value
  original.input='写到一半'
  kb.cite(a)
  kb.search.value='  请假  '
  kb.searchBody()
  assert.notEqual(kb.session.value.id,original.id)
  assert.match(kb.session.value.input,/「请假」/)
  assert.equal(kb.session.value.messages.length,0)
  kb.switchTo(original)
  assert.equal(kb.session.value.input,'写到一半')
  assert.deepEqual(kb.session.value.quotes,[a])
})
test('切换不取消，明确删除运行中会话才取消，重试不改新草稿',()=>{
  const kb=createWorkspace()
  let stopped,asked
  kb.bind({leave(){},stop(s){stopped=s},ask(...args){asked=args}})
  kb.state.agent={}
  const item=kb.session.value
  item.input='另一个问题'
  kb.cite(b)
  kb.send('之前的问题',{quotes:[a],context:{selection:{doc:a.doc}}})
  assert.equal(item.input,'另一个问题')
  assert.deepEqual(item.quotes,[b])
  assert.deepEqual(asked.slice(1),['之前的问题',[a],{selection:{doc:a.doc}}])
  kb.newChat()
  assert.equal(stopped,undefined)
  kb.removeSession(item.id)
  assert.equal(stopped,item)
})
test('有信号但没有正文的轮次单独报告异常，普通问候完成后无需过程摘要',()=>{
  for (const text of ['','  ','你好']){
    const message={answer:'',activity:createActivity({})}
    assert.equal(currentLabel(message.activity),'正在思考')
    for (const event of ['ModelStart','ThinkingStart','ThinkingEnd','AssistantContent','StreamEnd','LoopEnd']){
      acceptActivity(message,{event,stream_id:'m',content:{message_delta:text}})
    }
    assert.equal(message.activity.state,text.trim()?'done':'error')
    assert.deepEqual(groupsOf(message.activity),[])
  }
})
const call=(id,name,output)=>({type:'tool',name:'alear030_'+name,id,state:'success',output})
test('候选、资料卡、同节续读、不同原件版本和真正读过的资料分开统计',()=>{
  const rows=[call('1','kb_search',{items:Array(5).fill({}),total:200})]
  assert.equal(resultLabel(rows),'找到 5 份候选资料')
  rows.push(call('2','kb_get_card',{doc:'a',name:'A',source_version:'v1'}))
  assert.equal(resultLabel(rows),'已查看资料卡')
  for (const sid of [1,1,2])rows.push(call(String(rows.length+1),'kb_read_section',
    {doc:'a',sid,text:'正文',source_version:'v1',name:'A'}))
  assert.equal(resultLabel(rows),'已查阅 1 份资料')
  const grouped=groupsOf({items:rows})
  assert.equal(grouped.length,2)
  assert.equal(grouped[1].rows.length,4)
  assert.match(grouped[1].hint,/资料卡 · 2 节原文/)
  rows.push(call('6','kb_read_section',{doc:'a',source_version:'v2',sid:1,text:'另一版本'}))
  assert.equal(groupsOf({items:rows}).length,3)
  rows.push(call('7','kb_read_section',{doc:'c',source_version:'v1',sid:1,text:''}))
  assert.equal(resultLabel(rows),'已查阅 2 份资料')
})
test('页面动作可逐条复核，失败高亮不会被显示成成功',()=>{
  const rows=[call('1','goto',{opened:{sid:'s'}}),call('2','page_scroll',{delta:120}),
      {...call('3','page_highlight',{}),state:'error',error:{message:'失效'}}]
  assert.equal(resultLabel(rows),'已打开原文')
  assert.equal(failureLabel(rows),'未能高亮原文')
  const group=groupsOf({items:rows})[0]
  assert.equal(group.fail,1)
  assert.deepEqual(group.rows,rows)
  rows.push(call('4','page_highlight',{highlighted:{sid:'s'}}))
  assert.equal(resultLabel(rows),'已高亮原文')
})
