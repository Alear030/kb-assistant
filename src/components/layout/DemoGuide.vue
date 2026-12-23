<script setup lang="ts">
// 演示步骤抽屉（Ant Design Vue）。原型专用，不属于产品功能；用法与已知的坑见 README.md。
// 切身份、预置数据、跳页面都由父组件在 @go 里做，本组件只负责展示与开合。
import { onMounted, onUnmounted, ref } from 'vue'
import { Button as AButton, Drawer as ADrawer, Steps as ASteps } from 'ant-design-vue'
const AStep = ASteps.Step

export interface DemoGo {
  label: string
  /** 原样传回 @go，由父组件决定怎么切身份、跳页面 */
  payload: unknown
}

export interface DemoStep {
  title: string
  /** 谁来操作，如「管理员」 */
  who: string
  /** 怎么点、看什么；写位置前到页面上核对，后一步依赖前一步数据时写明 */
  say: string
  go: DemoGo[]
}

defineProps<{ title: string; steps: DemoStep[] }>()
const emit = defineEmits<{ go: [payload: unknown]; reset: [] }>()

const open = ref(false)

// 点页面空白处收起；弹窗和提示算「内部」，避免点确认框时抽屉被关
function closeOnOutsideClick(event: MouseEvent) {
  if (open.value && !(event.target as HTMLElement).closest('.demo-drawer, .demo-btn, .ant-modal-root, .ant-message')) open.value = false
}
onMounted(() => document.addEventListener('click', closeOnOutsideClick))
onUnmounted(() => document.removeEventListener('click', closeOnOutsideClick))
</script>

<template>
  <a-button class="demo-btn" size="small" @click.stop="open = !open">演示步骤</a-button>
  <!-- 非模态，打开时页面照常可点；不要加 get-container=false（顶栏 sticky 会把抽屉挤进顶栏） -->
  <a-drawer v-model:open="open" :title="`${title} · 演示步骤`" width="380" :mask="false" root-class-name="demo-drawer">
    <p class="tip">原型使用虚构资料，按关键词定位并摘录原句，未接入大模型。点「前往」打开独立的示例会话。</p>
    <slot />
    <a-steps direction="vertical" :current="-1" size="small">
      <a-step v-for="(s, i) in steps" :key="i" :title="s.title">
        <template #description>
          <div class="who">{{ s.who }}</div>
          <div class="say">{{ s.say }}</div>
          <div class="ops">
            <a-button v-for="g in s.go" :key="g.label" size="small" type="primary" ghost @click="open = false; emit('go', g.payload)">{{ g.label }}</a-button>
          </div>
        </template>
      </a-step>
    </a-steps>
    <template #footer>
      <!-- 重置 = 重新加载页面，演示状态都在内存里，别存 localStorage -->
      <a-button size="small" @click="open = false; emit('reset')">重置演示数据</a-button>
    </template>
  </a-drawer>
</template>

<style scoped>
.demo-btn {
  border-style: dashed;
}

.tip {
  margin: 0 0 14px;
  font-size: 12px;
  color: #909399;
}

.who {
  margin-top: 2px;
  font-size: 12px;
  color: var(--brand-red, #c00);
}

.say {
  margin: 4px 0 8px;
  font-size: 13px;
  line-height: 1.6;
  color: #606266;
}

.ops {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}
</style>
