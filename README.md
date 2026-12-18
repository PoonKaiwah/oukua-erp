# 欧跨 ERP（Amazon UK & DE 跨境自研系统）

面向 **Amazon 英国站（UK）与德国站（DE）** 的本地单机全栈跨境 ERP 系统，基于 **Next.js (App Router) + TypeScript + Tailwind CSS + Prisma + SQLite** 构建，采用 Apple / ChatGPT 极简浅色界面风格，所有核心数据与密钥均持久化存储在本地 SQLite 数据库中。

## 核心业务能力

### 1. 首页情报中心（0 付费 API · 12h 本地缓存）
- **英德 72 小时飙升热搜与实时看板**：实时显示英国/德国当地时间与 GBP/EUR 对人民币实时汇率，自动合并去重近 72 小时热搜并标注增速与重要度等级。
- **官方政策、安全召回与消费测评公报**：聚合英国 GOV.UK（DESNZ 能源政策、OPSS 产品召回）、德国 `produktwarnung.eu`、`Stiftung Warentest (test.de)` 与 `vzbv.de` 权威消费 RSS。
- **英德买家全链路蓝海信号雷达**：
  - **痛点真空**：Google 35 组英德刚需痛点探针 × Amazon UK/DE 联想供需曲线校验（优选 2–7 条联想词黄金区间）。
  - **问答求助 / 商超与比价异动 / 创客原型 / 垂直痛点 / 14 天气象触发**：覆盖 Reddit（Arctic Shift）、`gutefrage.net`、MoneySavingExpert、CamelCamelCamel、HotUKDeals、mydealz、Printables、StackExchange 及 Open-Meteo / DWD 气象预警。
  - **🎬 YouTube 英德测评 RSS**：并发拉取 9 个英德高活跃度家居、DIY、收纳清洁、园艺与数码测评频道官方 Atom RSS（`videos.xml?channel_id=...`），8 秒容错，纳入 12 小时缓存与免费中文批量翻译，并自动生成 UK/DE 词与 1688 找货词。
  - **🎵 TikTok 手动解析（严格不自动爬取）**：仅在蓝海雷达工具栏手动点击触发（`POST /api/trends/tiktok-parse`）。粘贴单条 TikTok 视频链接时，若本地 `8003` 服务在线则优先获取播放/点赞/文案，未启动时自动降级调用 TikTok 官方公开 `oEmbed` 免 Key 解析文案、作者、`#hashtag` 标签与封面；支持输入标签对接本地 `8003` 服务手动拉取，解析卡片置顶展示并可直接发起「AI 深度联想与站内交叉验证」。

### 2. 选品与立项工作台（投研级量化决策系统）
- **双轨运营策略切换（海运长线 / 政策与事件空运快反）**：支持首页政策召回（45 天）、14 天气象触发（30 天）、Google 72h 飙升一键立项自动预设空运快反（豁免 5 年衰减与小样本锁，提示 15 天上架与 150–300 件安全首单）；工作台顶部随时一键切换轨道并重算。
- **FBA 尺寸分段单一真源 & 国内手工打包人效**：统一计算体积重（`L × W × H / 5000`）、计费重、英德精确 FBA 运费及降档省费临界预警（尺寸超出 ≤ `2.0cm` 或重量超出 ≤ `40g` 精准提示可省 £ / €），同步核算首单打包工时与单小时打包创利（¥/h）。
- **竞品降噪体检、复采快照漂移、3 段价格生态位 & PPC 生存矩阵**：自动剔除广告/僵尸/不相关/IQR 价格异常噪点，拆分真弱竞品漏洞与近 90 天抄款扎堆预警，支持 T0 vs T+14 快照留存与漂移监测；可视化展示低价/腰部/溢价 3 段价格生态位空洞与 CVR 6%/8%/10% 保本最大 CPC 天花板。
- **右侧投研级量化立项书**：全面替代传统 100 分加分制，所有核心指标明确标注 `实测` / `推算` / `AI 推断` / `实盘校准` 来源；并排对比 UK vs DE 独立通行证、锚点价（德国联动 `idealo.de`）、1,000 次四剧本耦合蒙特卡洛盈利概率与 95% VaR、M1–M12 动态现金流与 M4 二次补货死亡谷、硬红线门禁体检清单、4 条逆向破局方程及双站组合 ROIC 对比。
- **选品列表科学排序 + 资金池叠峰校验 + 实盘参数校准**：默认按「通行证档位 → 年化 ROIC → 盈利概率」排序；内置「💰 资金池组合校验」叠加多候选品 12 个月现金流并预警穿仓月份与资金缺口，以及「🎯 实盘参数校准」自动用历史实盘退货率/CPC/头程单价纠偏模型先验。
- **全市场大盘 Excel/CSV 导入**：支持卖家精灵 67 字段表格拖拽解析、免费自动中文翻译、季节性/常青分类与多维爆品漏斗筛选。

### 3. Chrome 浏览器采集插件（`chrome-extension/`）
- **Amazon 英国站 (`amazon.co.uk`) & 德国站 (`amazon.de`)**：一键采集搜索页自然竞品与单品详情页尺寸重量、上架日期、小类目/BSR、徽章、跟卖数及 1–3 星差评，按 `站点 + ASIN` 联合去重同步至本地 ERP。
- **德国比价网 (`idealo.de`) 一键采集**：优先解析页面 `application/ld+json`（`Product` / `ItemList`）报价与商家数，兜底读取商品卡片价格并过滤 `< €3` 配件，计算德国零售中位价/均价/区间；点击「一键同步至欧跨 ERP」推送至 `/api/offsite-signals/idealo-push`，自动更新对应选品课题的德国中位零售价参考并点亮 `idealo.de` 站外信号。

### 4. 商品与包材 / 运营工作台
- **商品与包材中心**：本地 SKU 主档、包材 BOM 成本汇总、FBA 尺寸临界预警与英德法定合规核查表（区分 `STATUTORY` 法定硬性要求与 `AI_SUGGESTED` 建议）。
- **运营工作台**：开店与合规筹备看板、VOC 差评分析与国内自包装改款建议、海运排期与 FBA 补货调度。

## 本地运行

```bash
npm install
npx prisma db push
npm run dev
```

启动后访问 `http://localhost:3000`。

### Chrome 插件安装
1. 打开 Chrome 访问 `chrome://extensions/`，开启右上角 **开发者模式**。
2. 点击 **加载已解压的扩展程序**，选择项目根目录下的 `chrome-extension/` 文件夹。
3. 访问 `amazon.co.uk`、`amazon.de` 或 `idealo.de`，点击插件图标即可一键同步数据至本地 ERP。

### 可选零成本本地开源服务（在右上角「API 设置」中配置）
- **Amazon 采集（默认 `http://localhost:8001`）**：`omkarcloud/amazon-scraper`
- **Google 趋势与购物（默认 `http://localhost:8002`）**：`omkarcloud/google-scraper`
- **TikTok 手动解析（可选，默认 `http://localhost:8003`）**：`Douyin_TikTok_Download_API` / `TikTok-Api`（不强制启动，单条视频链接默认自动走 TikTok 官方公开 `oEmbed` 免 Key 解析）
