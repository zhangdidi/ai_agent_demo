# AI流式聊天Web应用（AI Agent入门作品集Demo）
## 项目介绍
本项目整合大模型API调用、SSE流式打字机输出、密钥安全中转、结构化Prompt工程、Markdown富文本渲染完整能力，可一键切换5类AI角色对话，适配公众号文案、代码排错、职场改写、文章总结等场景，是AI Agent入门实战完整项目。

### 核心特性
1. 后端Node中转服务，API密钥存放.env环境变量，杜绝前端泄露、跨域问题
2. SSE手写流式分片解析，逐字打字机实时输出，异常容错不页面卡死
3. Markdown完整渲染：加粗、标题、分割线、代码块、自动换行正常展示
4. 仿DeepSeek/豆包聊天UI：左右头像气泡区分「用户消息」「AI回复」
5. 5套预设结构化System提示词，一键切换角色，输出格式高度可控
6. 防重复并发请求、请求中断、网络异常友好提示、清空对话交互

## 技术栈
- 前端：原生HTML/CSS/JS、marked+DOMPurify Markdown解析、Fetch流式读取
- 后端：Node.js + Express、undici请求库、SSE服务端推送
- 大模型：DeepSeek deepseek-chat
- 安全方案：环境变量密钥隔离、CORS跨域、XSS过滤、请求体大小限制

## 本地部署启动
### 1. 安装依赖
```bash
npm install

### 启动后端服务
npm run dev
```
### 2. 配置环境变量
在项目根目录下创建`.env`文件，内容如下：
```bash
DEEPSEEK_KEY="你的秘钥"
```


### 3. 访问应用
打开浏览器，访问`双击index.html`，即可看到AI流式聊天Web应用。
