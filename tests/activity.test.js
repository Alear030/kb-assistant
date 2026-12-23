import test from 'node:test'
import assert from 'node:assert/strict'
import { createActivity, acceptActivity, endActivity, callsOf, modelsOf, toolHint, usageOf } from '../src/activity.js'
import { timelineOf, unresolved, updatesOf, stillWithdrawn } from '../src/progress.js'

function run() {
  const message={answer:'',activity:createActivity({model:'stub',thinking:'enabled'},0)}
  let seq=0
  const send=(event, content={}, stream_id='', n=++seq)=>acceptActivity(message,{event,content,stream_id,seq:n},n*100)
  return {message,send,log:message.activity}
}

test('只展示模型对用户的进度和真实回执，重复事件不会重复计数',()=>{
  const {message,send,log}=run()
  send('ModelStart',{},'m1')
  send('ThinkingStart',{},'m1')
  send('ThinkingEnd',{duration_ms:285},'m1')
  send('AssistantContent',{message_delta:'我在核对两份规则。'},'m1')
  send('StreamEnd',{finish_reason:'tool_calls',usage:{input:100,output:50,reasoning:12}},'m1')
  assert.equal(message.answer,'')
  assert.equal(modelsOf(log)[0].note,'我在核对两份规则。')
  const one={tool_call_id:'x',tool_call_name:'mcp__kb__alear030_kb_search'}
  const two={tool_call_id:'y',tool_call_name:'alear030_page_observe'}
  send('AssistantToolCallUpdate',{...one,tool_call_state:'waiting',tool_call_args:{query:'简写'}})
  send('AssistantToolCallUpdate',{...two,tool_call_state:'processing'})
  send('AssistantToolCallUpdate',{...one,tool_call_state:'processing',tool_call_args:{query:'原问',goal:'规则'},model_args:{query:'简写'}})
  send('AssistantToolCallUpdate',{...two,tool_call_state:'success',tool_call_return:{page:'reader'},tool_func_ms:35})
  send('AssistantToolCallUpdate',{...one,tool_call_state:'success',tool_call_return:{items:['文'.repeat(8000)]},tool_func_ms:200})
  send('AssistantToolCallUpdate',{...one,tool_call_state:'waiting'},'',6)
  const [a,b]=callsOf(log)
  assert.equal(callsOf(log).length,2)
  assert.equal(a.input.query,'原问')
  assert.equal(a.proposed.query,'简写')
  assert.equal(a.output.items[0].length,8000)
  assert.equal(a.state,'success')
  assert.equal(toolHint(a),'规则 · 返回 1 篇')
  assert.equal(b.ms,35)
  send('ModelStart',{},'m2')
  send('AssistantContent',{message_delta:'结论'},'m2')
  send('StreamEnd',{usage:{input:200,output:45,reasoning:8}},'m2')
  send('LoopEnd',{duration_ms:1111})
  assert.equal(message.answer,'结论')
  assert.equal(log.elapsed,1111)
  assert.deepEqual(usageOf(log),{input:300,output:95,total:395,reasoning:20,cost:null,listCost:null,unit:undefined,requests:2,finished:2})
})

test('进行中的请求不抹掉已有用量，接口零费用与参考标价分列',()=>{
  const {log,send}=run()
  send('ModelStart',{},'m1')
  send('StreamEnd',{usage:{input:100,output:6,cost:0,list_cost:0.012}},'m1')
  send('ModelStart',{},'m2')
  assert.equal(usageOf(log).total,106)
  assert.equal(usageOf(log).cost,0)
  assert.equal(usageOf(log).listCost,0.012)
  assert.equal(usageOf(log).unit,undefined)
  send('StreamEnd',{usage:{input:130,output:7,cost:0.11,currency:'USD'}},'m2')
  assert.equal(usageOf(log).cost,null)
})

test('停止后拒绝迟到回执，保留已完成的步骤和已有错误',()=>{
  const {send,log}=run()
  const action={tool_call_id:'A',tool_call_name:'alear030_page_click'}
  send('AssistantToolCallUpdate',{...action,tool_call_state:'error',tool_call_error:{message:'目标失效'}})
  send('AssistantToolCallUpdate',{...action,tool_call_id:'B',tool_call_state:'processing'})
  endActivity(log,'cancelled',2100)
  send('AssistantToolCallUpdate',{...action,tool_call_id:'B',tool_call_state:'success'})
  assert.equal(callsOf(log)[1].state,'cancelled')
  assert.equal(toolHint(callsOf(log)[0]),'目标失效')
  assert.equal(log.elapsed,2100)
})

test('没有调用的轮次、缺失用量和接口失败不会显示为零分或成功',()=>{
  const {send,log}=run()
  send('ModelStart',{},'m')
  send('StreamEnd',{error:true},'m')
  send('SystemError',{message:'超时'})
  send('LoopEnd')
  assert.equal(log.state,'error')
  assert.equal(log.error,'超时')
  assert.equal(callsOf(log).length,0)
  assert.equal(usageOf(log).total,null)
})

test('中间说过的话按顺序留在过程里，最终回答不混入',()=>{
  const {message,send,log}=run()
  const call=(id,state)=>send('AssistantToolCallUpdate',{tool_call_id:id,tool_call_name:'alear030_kb_search',tool_call_state:state})
  send('AssistantContent',{message_delta:'先查制度。'},'m1')
  call('a','waiting')
  assert.equal(message.answer,'')
  send('StreamEnd',{finish_reason:'tool_calls'},'m1')
  call('a','success')
  send('AssistantContent',{message_delta:'再核对'},'m2')
  send('AssistantContent',{message_delta:'例外。'},'m2')
  send('StreamEnd',{finish_reason:'tool_calls'},'m2')
  call('b','success')
  send('AssistantContent',{message_delta:'结论'},'m3')
  send('StreamEnd',{finish_reason:'stop'},'m3')
  send('LoopEnd',{duration_ms:9})
  assert.deepEqual(timelineOf(log).map(p=>p.text || p.rows.map(r=>r.id).join()),['先查制度。','a','再核对例外。','b'])
  assert.equal(message.answer,'结论')
  assert.equal(log.state,'done')
})

test('换参数后读到同一节不再算未完成，没补读的仍提示',()=>{
  const row=(name,state,input,output)=>({name:'mcp__kb__alear030_'+name,state,input,output})
  const fail=(doc,extra)=>row('kb_read_section','error',{doc,...extra})
  const read=(doc,sid)=>row('kb_read_section','success',{doc,sid},{doc,sid,text:'原文'})
  const missed=fail('w1@37fc#002')
  assert.deepEqual(unresolved([fail('w1@37fc#003'),missed,fail('w2#058'),read('w1','w1@37fc#003'),read('w2','w2#058')]),[missed])
  assert.equal(unresolved([fail('http://127.0.0.1:5208/#source?doc=w1&source_version=a&sid=w1%23001'),read('w1','w1#001')]).length,0)
  assert.equal(unresolved([fail('w1',{sid:'w1#001'}),read('w2','w2#001')]).length,1)
  assert.equal(unresolved([read('w1','w1#001'),fail('w1#001')]).length,1)
  assert.equal(unresolved([fail('w1@37fc',{sid:'w1@37fc#003'}),read('w1','w1@37fc#003')]).length,0)
  const upload=(state,file)=>row('kb_upload',state,{file},{})
  assert.equal(unresolved([upload('error','f1'),upload('success','f1')]).length,0)
  assert.equal(unresolved([upload('error','f1'),upload('success','f2')]).length,1)
})

test('只有成功的更新才给撤回入口',()=>{
  const {send,log}=run()
  const call=(id,state,extra)=>send('AssistantToolCallUpdate',{tool_call_id:id,tool_call_name:'mcp__kb__alear030_kb_update',tool_call_state:state,...extra})
  call('a','error',{tool_call_error:{message:'资料刚被更新过'}})
  call('b','success',{tool_call_return:{stored:true,document:{id:'x',source_version:'v2'}}})
  assert.deepEqual(updatesOf(log).map(d=>d.id),['x'])
  // 撤回记录一直带给助手，直到同一份资料又更新
  const messages=[{activity:log}],withdrawn=[{after:1,doc:'x',note:'已撤回'}]
  assert.deepEqual(stillWithdrawn({messages,withdrawn}),[{doc:'x',note:'已撤回'}])
  assert.deepEqual(stillWithdrawn({messages:[...messages,{activity:log}],withdrawn}),[])
})
