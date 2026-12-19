# Changelog

All notable changes to **欧跨 ERP（Amazon UK & DE 跨境自研系统）** are documented in this file.

## [2026-12-19] 修复长尾关键词导致 Google 5 年趋势与北美（US）直连兜底误报断连

### 长尾词渐进式核心词根提炼 + 本地代理自动探测 + 零量词与断连精准解耦
- **新增 `src/lib/trends-query-utils.ts`**：针对区块 A 常见的 5–8 词 Amazon Listing 长尾词（Google Trends 官方对过长修饰词直接返回 0 数据点 `timelineData: []`，此前被误判为接口未连通），内置英/德双语尺寸、车型适配与修饰词过滤词表，自动生成最多 5 级渐进候选词梯队（精简原词 → 3 词核心词根 → 2 词主干词 → 2 词品类名词组合 → 核心产品主名词）。
- **升级 `src/lib/trends-direct-server.ts`、`scrapers/google-scraper/server.mjs`、`src/lib/local-scrapers.ts`**：
  - 在 `8002` 本地微服务与 Next.js 内置免 Key 直连通道中同步接入渐进式核心词根回退机制，并自动探测本机常见代理端口（`127.0.0.1:7890` / `7897`）作为兜底。
  - 返回结构新增 `matchedQuery` 与 `reachable` 标记，严格区分「网络/代理未连通」与「Google Trends 已连通但词条本身零搜索量」。
- **升级 `src/app/api/offsite-trends/route.ts` 与 `src/components/BlockOffSite.tsx`**：当通过长尾提炼命中趋势曲线时，图表图例与状态栏自动透明标注 `UK · <核心词根>（长尾提炼）` / `DE · <核心词根>（长尾提炼）`，北美 `US_CHECK` 同步展示提炼后的核心词根与通道来源。

## [2026-12-19] 选品工作台开源补采扩容、趋势直连兜底、悬浮防遮挡与品牌垄断度去误判

### 开源补采升级 30 / 60 / 100 条串行翻页 + 部分落库 + UK 202 兜底
- **`scrapers/amazon-scraper/server.mjs`、`src/lib/local-scrapers.ts`、`src/app/api/competitors/local-scrape/route.ts`**：
  - 新增 `targetCount` 参数（支持 `30 / 60 / 100` 条，默认 `60`），改为最多 6 页**串行翻页抓取**并按 ASIN 跨页去重，页间加入 `1200–2000ms` 随机间隔防反爬。
  - 实现**部分成功保护（Partial Save）**：前几页已抓到的竞品在后续翻页遇到反爬时正常落库并温和提示止损页码，不丢弃已采数据。
  - UK 站透传 `country=GB` / `domain=amazon.co.uk`，首次 202/空结果自动等待 2 秒并降级短词重试 1 次；仍拦截时返回结构化 `fallbackSearchUrl`。
- **`src/components/BlockOnSite.tsx`**：补采按钮升级为 `30条 / 60条 / 100条` 紧凑切换控件，错误提示栏支持一键「打开 Amazon UK/DE 搜索页（用插件一键采集）」。

### Google 5 年趋势 & 北美（US）验证内置免 Key 直连兜底
- **新增 `src/lib/trends-direct-server.ts` & 升级 `/api/offsite-trends`**：保留本地 `8002` 作为优先通道，当 `8002` 未启动或超时时自动无缝降级到 Next.js 内置免 Key 直连 Google Trends（会话 Cookie 预热 + `/trends/api/explore` + `/trends/api/widgetdata/multiline`），同时覆盖 `GB`、`DE` 与北美 `US` 5 年曲线。
- **`src/components/BlockOffSite.tsx`**：仅在 `8002` 与内置直连均失败时展示降级引导，改为「导入官方 CSV / 检查代理设置」，移除误导性的「立即配置 API Key」。

### 悬浮「立项书」防遮挡 & 品牌名误判虚高垄断度修复
- **`src/components/EvaluationPanel.tsx`**：收起态悬浮胶囊移至右下角（`fixed bottom-6 right-6 z-40`），彻底避免遮挡区块 A 顶部 CSV 按钮与正文表单控件。
- **新增 `src/lib/brand-utils.ts` 并接入 `competitor-ingest.ts`、`competitor-cleaner.ts`、`niche-pocket-analyzer.ts`、`evaluation.ts`、`BlockOnSite.tsx`**：自动剥离 `Besuchen Sie den ...-Store` / `Visit the ... Store` 等前缀，拦截通用德/英品类词、超长德语复合名词（如 `Frontscheibenabdeckung`）及当前调研关键词词根，严禁把标题首词强行当成品牌；Top 3 品牌垄断度仅在已识别品牌的有效样本上统计并注明品牌覆盖率，彻底消除虚假 90%+ 垄断预警。

## [2026-12-19] 内置零依赖本地采集服务（8001/8002）与全站接口调通

### 内置开箱即用本地开源采集微服务
- **新增 `scrapers/amazon-scraper/server.mjs`（8001 端口）**：零外部依赖 Node.js 微服务，兼容 `/health`、`/products/search` 与 `/products/details`；自动探测本机代理（`127.0.0.1:7890` / `HTTPS_PROXY`），强制注入站点币种 Cookie（`i18n-prefs=EUR` / `GBP`）防止 VPN 出口节点触发日元/美元误显示，精准解析售价、品牌、星级、评论数、重量、尺寸与类目；如遇 Amazon 反爬校验（HTTP 202/CAPTCHA）诚实返回 `blocked` 状态并提示使用 Chrome 插件采集。
- **新增 `scrapers/google-scraper/server.mjs`（8002 端口）**：零外部依赖 Node.js 微服务，兼容 `/health`、`/trends/interest-over-time`（完整 5 年 261 周真实 Google Trends 曲线，支持会话 Cookie 预热防 429）、`/shopping` 与 `/autocomplete`。
- **同步更新 `启动欧跨ERP.command`、`src/lib/local-scrapers.ts`、`src/app/api/competitors/local-scrape/route.ts`、`src/app/api/system/ports/route.ts`**：支持双击自动检测并拉起 `scrapers/*/server.mjs`，将本地采集查询超时提升至 `15s`，并区分「端口未启动」与「站点反爬拦截」提示。

## [2026-12-19] 全站统一量化通行证、修复 idealo 离群锚点、首页抽屉全宽化与本地采集一键拉起

### 选品工作台清理旧打分残留 & `idealo.de` 异常高价锚点防护
- **全面移除旧版百分制与权重分文案**：
  - `WorkbenchTocTree.tsx`：移除区块 A 的 `XX分` 徽章，改为趋势数据就绪状态（`待拉趋势 / 持续上升 / 平稳刚需 / 季节波动 / 趋势下滑`）。
  - `BlockOffSite.tsx`、`BlockOnSite.tsx`、`BlockProfit.tsx`、`BlockCompliance.tsx`、`ResearchWorkbench.tsx`：彻底移除 `25 分权重`、`30 分权重`、`+20/+15/+5 分`、`100 分海运模型 +2 加分` 与旧评分保存提示，统一为量化业务定位标签（`需求周期与站外锚点`、`竞争降噪与生态位`、`双轨成本与抗压算账`、`英德合规硬红线`）。
- **修复 `idealo.de` 异常高价污染锚点价 Bug**：
  - `src/app/api/offsite-signals/idealo-push/route.ts`：计算德国零售中位价前新增 IQR 四分位离群值过滤，拦截混入的跨品类异常高/低价。
  - `src/lib/quant-decision-engine.ts` & `EvaluationPanel.tsx` & `BlockOffSite.tsx`：锚点价严格用于向下压测市场天花板；当 `offsiteMaxPriceEur > 2.5 × 目标售价` 时自动忽略离群值并输出黄色预警，并在区块 A 提供德国站外中位价「手动修正」与「一键清空」入口。

### 商品中心全面切换为量化通行证体系
- **`product-types.ts`、`product-server.ts`、`/api/products/from-selection`、`/api/research/[id]/approve`**：关联 `ProductResearch` 时通过 `serializeResearch` / `evaluateResearch` 透出完整 `quantDecision` 摘要（通行证、海运/空运轨道、UK/DE 独立结论、蒙特卡洛胜率、年化 ROIC、峰值资金、锚点净利率、数据置信度）。
- **`Badges.tsx`、`ProductsCenterClient.tsx`、`ProductDetailDrawer.tsx`**：新增 `QuantVerdictBadge` 统一通行证徽章，全面移除旧版 `XX 分` / `S/A/C 评分`，手工建档商品优雅展示「手工建档 · 未经选品评估」。

### 首页「产品联想与站内交叉验证工作台」抽屉化与全宽释放
- **`HomeDashboardClient.tsx` & `ProductAssociationDrawer.tsx`**：移除固定占宽 1/3 的右侧分栏，首页主内容区默认 100% 占满全宽；将联想工作台重构为默认收起的右侧浮层抽屉（宽度 `580px`），点击顶部/右下角「✨ 产品联想工作台」按钮或任意信号/热词/气象脉冲自动滑出，支持遮罩与 `Esc` 收起且完整保留当前结果。

### 启动脚本自动拉起本地 8001 / 8002 开源采集服务
- **`启动欧跨ERP.command`、`.env.example`、`.gitignore`**：启动主服务前自动检测 `8001` / `8002`（及可选 `8003`）端口并后台拉起本地开源采集服务（支持 `.env` 配置目录及自动扫描常见目录与 Python venv/uvicorn 入口），日志统一写入 `.logs/scraper-*.log`（已加入 `.gitignore`），最长等待 8 秒不阻塞主应用，退出时自动 `trap cleanup` 清理本次拉起的子进程。

## [2026-12-19] 政策公报卡片排版重构、HTML 实体解码与双语需求传导升级

### HTML 实体完整解码与正文抓取升级
- **新增 `src/lib/html-entities.ts`**：提供通用 `decodeHtmlEntities(text)` 工具，完整解码所有十进制/十六进制数字实体（`&#8211;`、`&#8217;`、`&#x2013;` 等）与常用命名实体（`&amp;`、`&nbsp;`、`&ndash;`、德语变音符等），支持二次编码还原与标签清洗，同步接入 `policy-bulletins.ts`、`policy-bulletins-server.ts` 及 `blue-ocean-signals-server.ts`。
- **升级 `src/lib/policy-bulletins-server.ts`**：存储键升级至 `POLICY_BULLETINS_STORE_V3`，RSS 解析按 `<content:encoded>` → `<content>` → `<summary>` → `<description>` 提取最完整正文（移除 160/260 字暴力截断）；对摘要 `< 120` 字符的条目按需轻量抓取原文 `<article>`/`<main>` 前 2000 字符（5 秒超时容错）；点击「立即刷新政策公报」完全绕过旧缓存重新生成。

### 全文中文核心总结与无截断双语需求传导
- **新增 `fullSummaryZh` 与 `titleEn` 字段**：在批量 Gemini 管道中同步产出 100–220 字完整中文原文总结（涵盖品牌/产品/法规、核心缺陷/要求、批次/时间/范围与官方建议）及完整英文标题翻译；未配置 AI Key 时自动降级展示完整解码中文译文，并通过免费德译英缓存通道补齐德国站英文标题。
- **升级 `src/lib/policy-bulletins.ts`**：彻底移除「需求传导」括号内原文的 `.slice(0, 42)` / `.slice(0, 40)` 硬截断，统一展示为德国站 `（完整德文原文 ｜ EN: 完整英文翻译）` 与英国站 `（完整英文原文）`。

### 前端政策卡片防截断与防遮挡修复
- **升级 `src/components/PolicyBulletinsBoard.tsx`**：彻底移除「来源」下方原文总结块的 `line-clamp-2` 与裁切限制，改为自然撑开布局（`h-auto`、`leading-relaxed`、`break-words`、`whitespace-pre-line`），网格采用 `items-stretch` 确保原文总结块与需求传导块间距清晰、100% 完整展示无遮挡。

## [2026-12-18] Google 72h 热搜三层降噪过滤升级

### 确定性热搜降噪过滤器（L1 + L2）
- **新增 `src/lib/trends-noise-filter.ts`**：导出 `filterGoogleTrendCandidates` 与 `isCommercialAmazonSuggestions`，零付费 API 依赖。
  - **L1 硬规则与 RSS 新闻语境狙击**：精准拦截泛国家/城市/政经/媒体词（`UK`、`英国`、`Germany`、`德国`、`Berlin`、`London`、`BBC`、`Wetter` 等）、体育赛事/球队对战与影视剧集/宕机/彩票词、超短/纯数字日期词，并同步解析 Google Trends RSS 的 `<ht:news_item_title>` 与 `<ht:news_item_snippet>` 狙击人名/明星/政要/球员特征（`PERSON`），同时保护含明确实体商品词根的真实选品词。
  - **L2 免费亚马逊英德联想商业意图反查**：对 L1 存活词并发查询免费 `completion.amazon.co.uk` / `completion.amazon.de` 下拉联想，若 `≥ 60%` 联想词仅为书籍/唱片/海报/国旗/球衣/明星周边则自动拦截。

### 后端三层过滤管线与自定义屏蔽词持久化
- **升级 `src/lib/google-trends-72h-server.ts` & `src/lib/google-trends-72h.ts`**：补齐 `<ht:news_item_snippet>` 提取、升级存储键至 `GOOGLE_TRENDS_72H_STORE_V2`、记录可溯源拦截日志 `filteredOut`；刷新时若已配置 Gemini，在单次批量调用中顺带输出 `zhTerm`、`entityType`（`PERSON | GEO_POLITICS | SPORTS_MEDIA | PHYSICAL_PRODUCT | EVENT_NEED`）、`productable` 与 `productAngle`，仅放行 `productable === true` 的实体商品/事件需求词；未配置或受限流时自动优雅降级至 L1+L2 + 免费翻译。
- **同步覆写全站 RSS 入口**：`src/app/api/keywords/daily-trends/route.ts` 与 `src/lib/trending-server.ts` 同步接入 L1 过滤器与自定义屏蔽词。
- **新增 `src/lib/trends-blocklist-server.ts` & `/api/trends/blocklist`**：支持在 `AppSetting`（`TRENDS_CUSTOM_BLOCKLIST`）永久读写自定义屏蔽词，并同步暴露于 `/api/settings`。

### 前端降噪溯源与一键屏蔽
- **升级 `src/components/GoogleTrends72hBoard.tsx`**：顶部新增极简可折叠状态条「已智能过滤 X 条人名/赛事/泛地名噪点」，展开可查看每条被拦截词、所属层级与原因，并支持新增/解除自定义屏蔽词防误杀；每张热搜卡片右上角新增一键「屏蔽此类词」按钮，点击立即持久化并从当前列表移除，同时展示 AI 提炼的「1688 实体切入」提示。

## [2026-12-18] 执行包 B：选品工作台与列表页投研级决策 UI 全面升级

### 首页联动双轨自动预设
- **`ProductAssociationDrawer.tsx` & `/api/research`**：从首页「政策公报 / 召回（45 天）」、「14 天气象触发（30 天）」或「Google 72h 飙升（45 天）」一键转入选品立项时，自动预设 `strategyTrack = "AIR_FAST_TRACK"` 与对应窗口期；其余常青/问答/创客信号自动预设 `SEA_LONG_TERM`。

### 工作台双轨切换、空运快反与打包人效
- **`ResearchWorkbench.tsx` & `BlockProfit.tsx`**：顶部吸顶栏新增极简「🚢 海运长线模式 / ✈️ 政策/事件空运快反」切换胶囊并自动持久化重算；空运快反模式展示「空运 DDP 单价」与「预计红利窗口」及 15 天上架周期/建议首单安全批量（150–300 件）；新增「单件手工打包/贴标耗时（秒）」实时核算首单总工时与单小时打包创利（¥/h）。

### 竞品降噪体检、生态位空洞与保本 CPC 矩阵
- **`BlockOnSite.tsx`**：新增顶部「数据降噪体检条」（过滤广告/僵尸/不相关/IQR 异常数、有效样本数、数据置信度）与「📸 保存当前快照」按钮及双截面价格/新链接漂移对比；区分展示「真弱竞品漏洞」与「⚠️ 近 90 天抄款扎堆预警」，补齐销量评论比、长尾存活率、平均变体数、页面质量代差与评论追赶周期；新增「3 段价格生态位空洞分析」与「PPC 保本 CPC 生存矩阵（CVR 6%/8%/10%）」。

### 投研级量化立项书与列表页组合校验
- **`EvaluationPanel.tsx`**：彻底移除旧版 100 分加分进度条，重构为投研级量化立项书（数据来源徽标区分 `实测`/`推算`/`AI 推断`/`实盘校准`），展示顶部通行证与战略徽章、UK vs DE 独立量化对比（锚点价联动 `idealo.de`、1,000 次耦合蒙特卡洛胜率与 95% VaR、单件 ROI、峰值资金、回正月份与年化 ROIC）、M1–M12 动态现金流与 M4 二次补货死亡谷图表、硬红线门禁体检清单、4 条逆向破局求解方程及双站组合对比条。
- **`ResearchListClient.tsx`、`PortfolioCashflowModal.tsx`、`CalibrationManagerModal.tsx`**：升级默认排序为「通行证档位 → 年化 ROIC → 盈利概率」，展示轨道/双站通行证/置信度/胜率/峰值资金/ROIC；新增顶部「💰 资金池组合校验」叠峰弹窗与「🎯 实盘参数校准」弹窗。

## [2026-12-18] 执行包 A：终极选品量化决策引擎与数据层重构（纯后端与模型层）

### 数据模型无损扩展（`prisma/schema.prisma`）
- **`ProductResearch` 新增双轨与人效字段**：`strategyTrack`（默认 `SEA_LONG_TERM` / 可选 `AIR_FAST_TRACK`）、`airFreightPricePerKg`（默认 `58` RMB/kg）、`eventWindowDays`（默认 `45` 天）、`packingSecondsPerUnit`（默认 `60` 秒），并同步更新 `seed-data.ts` 与 `research-serializer.ts`。
- **新增 `CompetitorSnapshot` 表**：记录 T0 vs T+14 天 UK/DE 跨时间竞品清洗快照（`cleanCount`、`medianPrice`、`p25Price`、`medianReviews`、`recent90dCount`、`cnSellerRatioPct`、`avgMonthlyNewReviews`）。
- **新增 `ModelCalibrationRecord` 表**：实盘闭环自校准表（`categoryTag`、`site`、`actualAvgPrice`、`actualReturnRatePct`、`actualAvgCpc`、`actualFreightPerKg`、`isActive`），激活后自动覆盖模型先验并标注 `CALIBRATED`。

### 英德 FBA 单一真源与核心量化引擎
- **FBA 尺寸分段单一真源（`src/lib/fba-size-tier.ts`、`erp-rules-engine.ts`、`fba-estimator.ts`）**：统一使用 `getAmazonSizeTier` 严格区分 UK（£）与 DE（€）费率表、`/5000` 体积重及 ≤ `2.0cm` / ≤ `40g` 降档省费预警，并标注 `dataSource: "CALCULATED"`。
- **竞品降噪、抄款潮与漂移清洗引擎（`src/lib/competitor-cleaner.ts`）**：按 UK/DE 严格隔离，依次剔除广告位、重复 ASIN、僵尸样本、关键词词根不相关噪点及 IQR 价格离群值；严格拆分「真弱竞品（>180 天老弱残兵）」与「近 90 天同价段抄款内卷潮（`stampedeRisk`）」；结合历史快照输出 `driftMetrics` 与 0–100 数据置信度 `dataConfidencePct`。
- **三段价格生态位空洞与竞争结构引擎（`src/lib/niche-pocket-analyzer.ts`）**：按低价卷王带 / 主流腰部带 / 品质溢价带三分位独立计算防御硬度与空洞机会指数并输出 `recommendedPocket`，同步计算 `salesToReviewRatio`、腰部长尾存活率 `tailSurvivalRatePct`、Amazon 自营占位、CN 卖家占比、变体压货预警、页面质量代差及评论追赶周期 `reviewCatchupMonths`。
- **投研级量化决策核心（`src/lib/quant-decision-engine.ts` & `src/lib/evaluation.ts`）**：
  - 实现海运长线 / 空运快反双轨成本、德国 `min(清洗中位价, idealo.de)` 双锚点定价、500 件固定认证摊销、PPC 第一性原理 CPC 生存矩阵（CVR 6%/8%/10%）及国内手工打包人效（`< ¥80/h` 预警）。
  - 实现确定性种子（Mulberry32）1,000 次四剧本耦合蒙特卡洛（常态 55% / 价格战 20% / 退货雪崩 15% / 物流延误或窗口失效 10%），输出盈利概率、`p50MarginPct`、`p10TailMarginPct` 与 `var95MaxLossRmb`。
  - 实现海运 12 个月动态现金流（含 M3 冷启动、M4 二次补货死亡谷、14 天回款与 180/270 天库龄监测）与空运 60 天快反模型，计算峰值资金占用、现金流回正月份与年化 ROIC。
  - 落地海运 6 条 / 空运 4 条硬红线门禁（输出 `GO | CONDITIONAL | REJECT | PENDING` 与 `gateChecks[]`）、4 条逆向破局求解方程（`solveActionableFixes`）及双站协同组合推荐（`portfolioRecommendation`），同时在 `evaluation.ts` 保留全部向后兼容字段与 `sortPriorityKey`。

### 新增后端 API 路由与启动脚本同步
- `GET/POST /api/research/[id]/snapshot`：保存当前 UK/DE 清洗快照并返回双截面漂移对比。
- `GET/POST/DELETE /api/calibration`：管理实盘校准记录。
- `POST /api/research/portfolio-cashflow`：多项目 12 个月现金流联合叠加模拟与预算穿仓预警。
- 同步升级本地双击启动脚本 `启动欧跨ERP.command`（支持自动检测 `prisma/schema.prisma` 变更并无损同步 SQLite）。

## [2026-12-17] 蓝海情报与站外比价扩展：YouTube 英德测评 RSS + idealo.de 插件比价 + TikTok 手动解析

### YouTube 英德测评频道 Atom RSS（12h 免费自动缓存）
- **新增 `YOUTUBE_REVIEWS` 通道（`src/lib/blue-ocean-signals.ts`、`src/lib/blue-ocean-signals-server.ts`）**：并发拉取 9 个英德高活跃度家居、DIY、收纳清洁、园艺与数码测评频道官方 Atom RSS（`https://www.youtube.com/feeds/videos.xml?channel_id=...`），单源 8 秒容错，自动解析标题、链接、发布时间、播放量、摘要与封面，生成 UK/DE 词与 1688 找货词并纳入现有 12 小时 SQLite 缓存与批量中文翻译管道。
- **蓝海雷达筛选胶囊（`src/components/BlueOceanRadarBoard.tsx`）**：新增「YouTube 测评」筛选胶囊与视频封面缩略图展示。

### Chrome 插件 idealo.de 德国比价一键采集
- **扩展插件权限与抓取引擎（`chrome-extension/manifest.json`、`content.js`、`popup.js`、`popup.html`）**：支持 `https://www.idealo.de/*`，优先解析页面内 `<script type="application/ld+json">` 中的 `Product` / `ItemList` 价格与商家数，兜底读取搜索结果卡片标题与欧元报价，过滤 `< €3` 的低价配件并计算德国站零售中位价、均价与价格区间。
- **新建后端同步接口（`src/app/api/offsite-signals/idealo-push/route.ts`、`src/lib/cors.ts`）**：支持 CORS 预检与 `idealo.de` 来源放行，接收插件推送的报价样本后自动更新 `ProductResearch.offsiteMaxPriceEur`（取中位价）、点亮 `offsiteSources` 中的 `"idealo.de"`、写入德国价格带摘要至 `offsiteNotes` 并重新计算评估总分。

### TikTok 手动解析（严格禁止定时/自动爬取）
- **可选本地服务配置（`src/lib/local-scrapers.ts`、`src/app/api/settings/route.ts`、`src/app/api/system/ports/route.ts`、`src/components/ApiSettingsModal.tsx`）**：新增可选配置项 `LOCAL_TIKTOK_SCRAPER_URL`（默认 `http://localhost:8003`）与启停开关，支持对接开源 `Douyin_TikTok_Download_API` / `TikTok-Api`，默认不强制启动。
- **仅限 POST 手动触发解析（`src/app/api/trends/tiktok-parse/route.ts`）**：严禁接入首页自动刷新或 12h 定时任务。单条视频链接优先尝试本地 8003 服务，未启动时自动降级调用 TikTok 官方公开 `oembed` 接口免 Key 提取文案、作者、所有 `#hashtag` 标签与封面；手动标签拉取仅在本地 8003 在线时执行，离线时返回清晰 Docker 启动提示。
- **蓝海雷达前端入口（`src/components/BlueOceanRadarBoard.tsx`）**：工具栏新增「🎵 TikTok 手动解析（不自动爬取）」展开输入条，解析结果以卡片形式置顶展示，支持热词点击、方向标记与右侧「AI 深度联想与站内交叉验证」。

## [2026-12-16] 选品与算账核心引擎重构：FBA 单一真源 + 五维商业实战决策引擎 + 英德双站独立风控熔断

### FBA 尺寸分段与临界省费预警统一（Single Source of Truth）
- **单一真源引擎（`src/lib/fba-size-tier.ts`）**：升级 `getAmazonSizeTier`，统一返回英德双站精确配送费（`ukFeeGbp` / `deFeeEur`）、体积重（`L × W × H / 5000`）、计费重以及全部可达成的降档省费预警列表 `thresholdAlerts`（尺寸超出上一档上限 ≤ `2.0cm` 或计费重超出更便宜重量档 ≤ `40g` 时触发，精准计算英国可省 `£X.XX` 与德国可省 `€X.XX`）。
- **消除重复硬编码（`src/lib/erp-rules-engine.ts`、`src/lib/fba-estimator.ts`）**：移除 `erp-rules-engine.ts` 内重复的 `tierTargets` 与 `weightBrackets` 估算逻辑，统一由 `getAmazonSizeTier` 驱动 `analyzeFbaSizeAndThreshold`，并将 `fba-estimator.ts` 收敛为兼容薄封装，确保选品区块 C、商品中心抽屉与包装推荐器结果完全一致。

### 五维商业实战决策引擎与英德双站独立风控熔断
- **扩展站内竞争与价格锚点指标（`src/lib/evaluation.ts`）**：新增弱竞品漏洞列表 `weakCompetitors` 与 `weakCompetitorCount`（`(reviewsCount < 50 || rating < 4.2) && monthlySales >= 100`）、英德站点售价中位数 `ukMedianPriceGbp` / `deMedianPriceEur`、`p25Price` / `p75Price`、`p25Reviews`、`medianReviewsCount`、`avgMonthlyNewReviews` 与 `avgVariationCount`。
- **市场中位价抗压与固定认证摊销**：新增竞品 P50 中位价真实净利率 `ukMarginAtMedianPct` / `deMarginAtMedianPct`；勾选带电（`¥10/件`）或食品/儿童（`¥8/件`）属性时自动按首单 500 件摊销固定检测注册费，同步计算抗压净利率与单件资金回报率 `unitRoiPct`。
- **五维 100 分单站独立评估（`src/lib/scoring-engine.ts`）**：按 `UK` / `DE` 独立执行 `evaluateSingleMarketplace`（市场需求与周期 20 分 / 竞争格局与冷启动 25 分 / 差异化护城河 15 分 / 真实价格带利润与 ROI 25 分 / 物理与合规安全 15 分）。
- **五大硬性商业风控熔断降级（Grade Cap Guardrails）**：命中虚高定价、抗压与广告生存线（保守亏损或 ACOS < 22%）、死海无漏洞（样本 ≥ 8 且 0 弱竞品且 P50 > 300 评）、公模裸奔（弱竞品 < 2 且无痛点与 Bundle）或低资金回报率（ROI < 45%）时，强制封顶为 `C 级`，保留 `rawScore` 并输出具体 `capReasons` 与双站立项策略徽章 `strategyBadge`。

### 前端工作台与列表页升级
- **`src/components/BlockOnSite.tsx`**：区块 B 第 4 张统计卡片并列展示「弱竞品漏洞 X 条」及代表 ASIN。
- **`src/components/EvaluationPanel.tsx`**：展示立项策略建议徽章、UK / DE 独立评级对比卡片（含中位价 P50、中位价净利、弱竞品漏洞、评论 P50、单件 ROI）、商业风控熔断原因横幅及五维 100 分进度条。
- **`src/components/ResearchListClient.tsx`**：列表表格与卡片视图同步展示 UK / DE 独立评级微标与中位价净利率提示。

## [2026-12-16] 首页全链路情报中心、全局 AI 计数实时刷新与站内交叉验证
- **全局 AI 计数实时刷新**：在 `AppShell.tsx` 增加轻量 `window.fetch` 拦截器与 `erp-ai-usage-updated` 联动，调用任意 AI 分析接口后顶部安全锁计数无需刷新页面自动更新。
- **英德买家全链路免费数据源**：政策公报新增英国 DESNZ Atom、OPSS 召回、德国 `produktwarnung.eu`、`Stiftung Warentest (test.de)` 与 `vzbv.de` 4 路消费 RSS；蓝海雷达修正伪蓝海算分曲线（2–7 联想词黄金峰值），扩展至 35 组英德刚需痛点探针并新增 `BUYER_FORUM_QA`、`MAKER_PROTOTYPE`、`PRICE_DROP_SURGE` 通道及每卡「重点热词矩阵」。
- **AI 产品联想与亚马逊站内交叉验证**：`product-associator.ts` 与 `ProductAssociationDrawer.tsx` 新增 `crossValidateWithAmazon` 对比诊断面板，支持一键带关键词、改款建议与实采竞品样本转入选品立项。
