# Changelog

All notable changes to **欧跨 ERP（Amazon UK & DE 跨境自研系统）** are documented in this file.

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
