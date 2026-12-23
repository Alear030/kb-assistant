# kb-assistant 知识库助手

对着一批制度文档提问，助手自己去查、读原文、给出处，并在旁边把依据的原句打开、高亮给你看。

![提问之后，左边是带出处的回答，右边打开原文并高亮依据的句子](docs/img/answer.png)

这是 [Alear030-system](https://github.com/Alear030/Alear030-system) 内核接入的第二个系统。对话循环、工具调度、会话保存用内核现成的，这个仓库写的是业务部分：查资料的工具、网页、助手说明。第一个接入的是 [LittleP](https://github.com/Alear030/LittleP)，内核的源头是 [Alear030](https://github.com/Alear030/Alear030)。

## 跑起来

需要 Python 3.11 以上、Node.js 20 以上，和一个 OpenAI 兼容、支持工具调用的模型接口。检索在本机算，不调用别的服务。

```bash
git clone --recurse-submodules https://github.com/Alear030/kb-assistant.git
cd kb-assistant
npm install && npm run build
python -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt   # Windows：.venv\Scripts\python
cp .env.example .env                                          # 填 MODEL_BASE、MODEL_NAME、MODEL_KEY
.venv/bin/python -m backend
```

打开 <http://127.0.0.1:5198>，可以试这几句：

- 甲院进修生请假获批后没打卡，会算缺勤吗？把依据的原句打开给我看。
- 提前返岗要办什么？

测试不需要模型：

```bash
npm test
.venv/bin/python -m unittest discover -s tests -p "test_*.py"
```

## 里面是什么

```mermaid
flowchart LR
  B["网页（Vue）<br/>对话 · 阅读区 · 页面工具"] <-- "HTTP + SSE" --> W["backend/webapp.py<br/>登录 · 会话归属 · 装配内核"]
  W --- K["engine/<br/>Alear030-system v0.1"]
  K -- "MCP" --> S["backend/service.py<br/>5 个查阅工具"]
  S --- L["backend/library.py<br/>章节 · 版本 · 出处"]
  L --- R["backend/retrieval.py<br/>关键词检索 + 标题标签加权"]
```

| 位置 | 做什么 |
|---|---|
| `src/` | 网页。`documents.js` 放示例资料；`pageTools.json` 声明模型能在页面上做的事：打开原文、高亮句子、看页面、点按钮、滚动 |
| `src/agentClient.js` | 发消息、收事件流、断线后从断点继续收 |
| `backend/library.py` | 资料库：把文档切成章节，每份带版本号，回执里给可以打开的出处 |
| `backend/retrieval.py` | 示例资料和默认检索。检索只排顺序，答不答得出由模型读过原文再说 |
| `backend/protocol.py` | 把资料库包成 MCP 工具：搜索、列文档、看文档概述、找原词、读章节 |
| `backend/webapp.py` | 装配内核：接上查阅服务、换成自己的助手说明、按浏览器会话区分每个人的对话 |
| `backend/assistant.md` | 助手说明，也就是给模型的话 |
| `engine/` | 内核，Git 子模块，固定在 v0.1 |

## 一次提问经过哪里

1. 网页发出问题，并告诉内核当前页面能做哪些操作。
2. 模型决定搜什么；查阅服务返回候选章节，不替它挑答案。
3. 模型读几节原文，需要时再搜。
4. 用户要看依据，模型就让网页打开那一节、高亮那句话。网页执行完把结果发回来。
5. 模型写回答，出处是带文档版本的链接。文档改过之后，旧出处会提示版本变了。

## 换成自己的资料

替换 `src/documents.js` 里的数据就行，网页和检索读的是同一份。每份文档要有编号、标题、适用范围、版本和章节。重启后生效。

想换检索做法，照 `ExampleSearch` 写一个带 `order(docs, secs, query, goal, keywords, tags)` 的类交给 `Library`，返回每份文档命中的章节，先后就是排名，工具和网页都不用动。

## 这个版本的范围

- 资料全部虚构，与任何真实单位无关。
- 示例库 9 份资料、35 节。检索是本机 BM25，没有向量检索。
- 「上传文档」入口关闭：原来的查重依赖一个付费接口，没有放进来。拖进网页的文件只在当前浏览器里打开看。
- 默认只监听 127.0.0.1。要给别人用，设置 `KB_WEB_PASSWORD` 和 `KB_TOKEN`，并放到自己的登录和 HTTPS 后面。
- 知识库对内核做了两处自己的处理：搜索词用用户的原话替换模型改写的词；检索回执完整展示给网页。它们写在 `backend/webapp.py`，接别的系统时不必照搬。

## 参与

这个仓库从日常开发的源头单向导出。欢迎提 issue；代码修改会先合回源头，再随下一次导出出现在这里。

[MIT](LICENSE) © Alear030
