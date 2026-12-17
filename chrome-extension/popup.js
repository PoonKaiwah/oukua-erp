const ERP_BASE_URL = "http://localhost:3000";
const STORAGE_KEY_RESEARCH_ID = "oukua_last_research_id";

const STATUS_LABELS = {
  RESEARCHING: "调研中",
  SAMPLED: "已寄样测试",
  APPROVED: "已立项",
  REJECTED: "已淘汰",
};

const SITE_LABELS = {
  UK: "UK",
  DE: "DE",
  UK_DE: "英德双站",
};

let extractedPayload = null;
let erpOnline = false;

const el = {
  erpDot: document.getElementById("erpDot"),
  erpStatusText: document.getElementById("erpStatusText"),
  researchSelect: document.getElementById("researchSelect"),
  modeTitle: document.getElementById("modeTitle"),
  siteBadge: document.getElementById("siteBadge"),
  modeSub: document.getElementById("modeSub"),
  previewContainer: document.getElementById("previewContainer"),
  syncBtn: document.getElementById("syncBtn"),
  rescanBtn: document.getElementById("rescanBtn"),
  feedbackBanner: document.getElementById("feedbackBanner"),
};

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showBanner(type, html) {
  el.feedbackBanner.className = `banner show ${type}`;
  el.feedbackBanner.innerHTML = html;
}

function clearBanner() {
  el.feedbackBanner.className = "banner";
  el.feedbackBanner.innerHTML = "";
}

function updateSyncButtonState() {
  const hasAmazonItems =
    extractedPayload &&
    Array.isArray(extractedPayload.items) &&
    extractedPayload.items.length > 0;
  const hasIdealoPrices =
    extractedPayload &&
    extractedPayload.mode === "idealo" &&
    Array.isArray(extractedPayload.prices) &&
    extractedPayload.prices.length > 0;
  el.syncBtn.disabled = !(erpOnline && (hasAmazonItems || hasIdealoPrices));
}

async function loadResearchList() {
  el.erpDot.className = "dot";
  el.erpStatusText.textContent = "连接本地 ERP...";

  try {
    const res = await fetch(`${ERP_BASE_URL}/api/research`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const items = Array.isArray(data?.items) ? data.items : [];

    erpOnline = true;
    el.erpDot.className = "dot online";
    el.erpStatusText.textContent = "本地 ERP 已连接";

    if (items.length === 0) {
      el.researchSelect.innerHTML = `<option value="">暂无课题（请先在 ERP 首页新建）</option>`;
      el.researchSelect.disabled = true;
      showBanner(
        "warn",
        "本地 ERP 中暂无选品课题，请先前往 <strong>localhost:3000</strong> 新建一条选品调研后再推送。"
      );
      updateSyncButtonState();
      return;
    }

    // Prefer saved selection if still present, else most recent RESEARCHING, else latest item
    const stored = await chrome.storage.local.get(STORAGE_KEY_RESEARCH_ID);
    const savedId = stored?.[STORAGE_KEY_RESEARCH_ID] || "";
    const latestResearching = items.find((i) => i.status === "RESEARCHING");
    const defaultId =
      (items.some((i) => i.id === savedId) && savedId) ||
      latestResearching?.id ||
      items[0].id;

    el.researchSelect.innerHTML = items
      .map((item) => {
        const statusText = STATUS_LABELS[item.status] || item.status;
        const siteText = SITE_LABELS[item.targetSite] || item.targetSite;
        const count = Array.isArray(item.competitors) ? item.competitors.length : 0;
        const label = `[${statusText}] ${item.name} (${siteText} · ${count}条竞品)`;
        const selected = item.id === defaultId ? "selected" : "";
        return `<option value="${escapeHtml(item.id)}" ${selected}>${escapeHtml(label)}</option>`;
      })
      .join("");
    el.researchSelect.disabled = false;
  } catch (err) {
    erpOnline = false;
    el.erpDot.className = "dot offline";
    el.erpStatusText.textContent = "未检测到本地 ERP";
    el.researchSelect.innerHTML = `<option value="">无法连接 http://localhost:3000</option>`;
    el.researchSelect.disabled = true;
    showBanner(
      "error",
      "未能连接到本地欧跨 ERP（<code>http://localhost:3000</code>）。请确认本地开发服务已启动后重新打开插件。"
    );
  } finally {
    updateSyncButtonState();
  }
}

function renderUnsupported(message) {
  extractedPayload = null;
  el.modeTitle.textContent = "请在亚马逊英/德站或 idealo.de 使用";
  el.siteBadge.textContent = "未识别";
  el.modeSub.textContent =
    message || "当前页面不是亚马逊英/德站 (amazon.co.uk / amazon.de) 或德国比价网 (idealo.de)。";
  el.previewContainer.innerHTML = `
    <div class="quick-sites">
      <a href="https://www.amazon.co.uk/" target="_blank" rel="noreferrer">英国站 UK ↗</a>
      <a href="https://www.amazon.de/" target="_blank" rel="noreferrer">德国站 DE ↗</a>
      <a href="https://www.idealo.de/" target="_blank" rel="noreferrer">idealo.de ↗</a>
    </div>
  `;
  updateSyncButtonState();
}

function formatPriceSymbol(currency) {
  return currency === "EUR" ? "€" : "£";
}

function renderExtractedData(data) {
  extractedPayload = data;

  if (!data || data.mode === "unsupported" || data.mode === "other_amazon") {
    renderUnsupported(data?.message);
    return;
  }

  if (data.mode === "idealo") {
    const prices = Array.isArray(data.prices) ? data.prices : [];
    const titles = Array.isArray(data.sampleTitles) ? data.sampleTitles : [];
    el.modeTitle.textContent =
      prices.length > 0
        ? `德国比价模式：已提取 ${prices.length} 个欧元报价`
        : "德国比价模式：未检测到有效报价（≥ €3）";
    el.modeSub.textContent = data.keyword
      ? `关键词「${data.keyword}」· 已过滤 <€3 低价配件，同步将自动更新德国站中位价并点亮 idealo.de`
      : "已过滤 <€3 低价配件，同步将自动更新德国站中位价参考并点亮 idealo.de 信号";

    if (prices.length === 0) {
      el.previewContainer.innerHTML = `<div class="mode-sub">当前 idealo.de 页面暂未解析到有效商品价格，请进入搜索结果页或商品比价页后点击「重新识别」。</div>`;
    } else {
      el.previewContainer.innerHTML = `
        <div class="spec-grid tabular">
          <div class="spec-box">
            <div class="spec-label">德国零售中位价 (P50)</div>
            <div class="spec-val">€${Number(data.medianPrice || 0).toFixed(2)}</div>
          </div>
          <div class="spec-box">
            <div class="spec-label">德国零售均价</div>
            <div class="spec-val">€${Number(data.avgPrice || 0).toFixed(2)}</div>
          </div>
          <div class="spec-box">
            <div class="spec-label">有效价格区间</div>
            <div class="spec-val">€${Number(data.minPrice || 0).toFixed(2)} ~ €${Number(data.maxPrice || 0).toFixed(2)}</div>
          </div>
          <div class="spec-box">
            <div class="spec-label">报价 / 商家数</div>
            <div class="spec-val">${prices.length} 报价 · ${Number(data.offerCount || prices.length)} 商家</div>
          </div>
        </div>
        ${
          titles.length > 0
            ? `<div class="preview-list">
                ${titles
                  .slice(0, 6)
                  .map(
                    (t, idx) => `
                  <div class="preview-item">
                    <div class="preview-info">
                      <div class="preview-title">${idx + 1}. ${escapeHtml(t)}</div>
                    </div>
                  </div>
                `
                  )
                  .join("")}
              </div>`
            : ""
        }
      `;
    }
    updateSyncButtonState();
    return;
  }

  const items = Array.isArray(data.items) ? data.items : [];
  el.siteBadge.textContent = data.siteLabel || data.site;

  if (data.mode === "search") {
    const siteCn = data.site === "DE" ? "德国站" : "英国站";
    el.modeTitle.textContent = `搜索页模式：已识别 ${items.length} 条${siteCn}竞品`;
    const skippedNote =
      data.sponsoredSkipped > 0
        ? `已自动过滤 ${data.sponsoredSkipped} 条广告位 · `
        : "";
    el.modeSub.textContent = `${skippedNote}同步时按 站点 + ASIN 联合去重（英德同 ASIN 互不覆盖）`;

    if (items.length === 0) {
      el.previewContainer.innerHTML = `<div class="mode-sub">当前搜索页未检测到自然搜索商品卡片，请向下滚动等待加载完成后点击「重新识别」。</div>`;
    } else {
      const sym = formatPriceSymbol(data.currency);
      el.previewContainer.innerHTML = `
        <div class="preview-list">
          ${items
            .map((item) => {
              const priceStr = item.price > 0 ? `${sym}${item.price.toFixed(2)}` : "无售价";
              const salesStr =
                item.sales_source === "official"
                  ? `月销 ${item.monthly_sales}+`
                  : `月销 ~${item.monthly_sales} (估)`;
              const ratingStr = item.rating > 0 ? `★ ${item.rating}` : "暂无评分";
              const sellersNum = Math.max(1, Number(item.sellers_count) || 1);
              const sellersStr = sellersNum > 1 ? `${sellersNum}家跟卖` : "1家独卖";
              const badgesStr =
                Array.isArray(item.listing_badges) && item.listing_badges.length > 0
                  ? `<span>${escapeHtml(item.listing_badges.slice(0, 2).join(" · "))}</span>`
                  : "";
              const thumb = item.image_url
                ? `<img class="preview-thumb" src="${escapeHtml(item.image_url)}" alt="" />`
                : "";
              return `
                <div class="preview-item">
                  ${thumb}
                  <div class="preview-info">
                    <div class="preview-title">${escapeHtml(item.title)}</div>
                    <div class="preview-meta tabular">
                      <span>${escapeHtml(item.asin)}</span>
                      <span>${priceStr}</span>
                      <span>${salesStr}</span>
                      <span>${ratingStr} (${item.reviews_count})</span>
                      <span>${sellersStr}</span>
                      ${badgesStr}
                    </div>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }
  } else if (data.mode === "detail") {
    const item = items[0];
    if (!item) {
      renderUnsupported("未能从当前商品详情页解析到 ASIN 信息。");
      return;
    }

    el.modeTitle.textContent = data.hasDimensions
      ? "单品模式：已提取尺寸与价格信息"
      : "单品模式：已提取价格与评分信息";
    el.modeSub.textContent = data.hasDimensions
      ? "推送后将自动补充该 ASIN 的尺寸重量并估算 FBA 尾程费"
      : "页面参数表未展示包装尺寸，可推送基础信息并在区块 C 估算";

    const sym = formatPriceSymbol(item.currency);
    const dimText =
      item.length_cm > 0 && item.width_cm > 0 && item.height_cm > 0
        ? `${item.length_cm} × ${item.width_cm} × ${item.height_cm} cm`
        : "未识别";
    const weightText = item.weight_g > 0 ? `${item.weight_g} g` : "未识别";
    const salesText =
      item.sales_source === "official"
        ? `${item.monthly_sales}+ / 月 (官方)`
        : `~${item.monthly_sales} / 月 (估算)`;

    const sellersNum = Math.max(1, Number(item.sellers_count) || 1);
    const sellersText = sellersNum > 1 ? `${sellersNum} 家跟卖` : "1 家独卖";

    el.previewContainer.innerHTML = `
      <div class="preview-item" style="margin-top: 10px;">
        ${
          item.image_url
            ? `<img class="preview-thumb" src="${escapeHtml(item.image_url)}" alt="" />`
            : ""
        }
        <div class="preview-info">
          <div class="preview-title">${escapeHtml(item.title)}</div>
          <div class="preview-meta tabular">
            <span>ASIN: ${escapeHtml(item.asin)}</span>
            <span>品牌: ${escapeHtml(item.brand || "未标注")}</span>
            <span>跟卖: ${sellersText}</span>
          </div>
        </div>
      </div>
      <div class="spec-grid tabular">
        <div class="spec-box">
          <div class="spec-label">售价 / 评分</div>
          <div class="spec-val">${item.price > 0 ? `${sym}${item.price.toFixed(2)}` : "-"} · ★${item.rating || "-"} (${item.reviews_count})</div>
        </div>
        <div class="spec-box">
          <div class="spec-label">近一月销量</div>
          <div class="spec-val">${salesText}</div>
        </div>
        <div class="spec-box">
          <div class="spec-label">包装尺寸 (L×W×H)</div>
          <div class="spec-val">${dimText}</div>
        </div>
        <div class="spec-box">
          <div class="spec-label">单品重量</div>
          <div class="spec-val">${weightText}</div>
        </div>
        <div class="spec-box">
          <div class="spec-label">上架日期</div>
          <div class="spec-val">${escapeHtml(item.listing_date || "未披露")}</div>
        </div>
        <div class="spec-box">
          <div class="spec-label">小类目 / BSR</div>
          <div class="spec-val">${escapeHtml(
            item.sub_category
              ? `${item.sub_category}${item.bsr_rank ? ` (#${item.bsr_rank})` : ""}`
              : "未识别"
          )}</div>
        </div>
      </div>
      ${
        Array.isArray(item.listing_badges) && item.listing_badges.length > 0
          ? `<div class="mode-sub" style="margin-top: 8px;">已识别徽章：${escapeHtml(
              item.listing_badges.join(" · ")
            )}</div>`
          : ""
      }
    `;
  }

  updateSyncButtonState();
}

async function scanActiveTab() {
  clearBanner();
  el.modeTitle.textContent = "正在扫描当前页面...";
  el.siteBadge.textContent = "扫描中";

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !tab.url) {
      renderUnsupported("无法读取当前标签页信息。");
      return;
    }

    const isSupportedSite =
      /^https:\/\/www\.(amazon\.(co\.uk|de)|idealo\.de)\//i.test(tab.url);
    if (!isSupportedSite) {
      renderUnsupported("当前标签页不是亚马逊英/德站 (amazon.co.uk / amazon.de) 或德国比价网 (idealo.de)。");
      return;
    }

    let response = null;
    try {
      response = await chrome.tabs.sendMessage(tab.id, {
        action: "EXTRACT_AMAZON_DATA",
      });
    } catch {
      // Tab may have been opened prior to installing/reloading the extension: inject content.js dynamically
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["content.js"],
      });
      response = await chrome.tabs.sendMessage(tab.id, {
        action: "EXTRACT_AMAZON_DATA",
      });
    }

    if (response && response.ok) {
      renderExtractedData(response.data);
    } else {
      renderUnsupported(response?.error || "页面结构识别失败，请刷新亚马逊页面后重试。");
    }
  } catch (err) {
    renderUnsupported("无法读取当前页面内容，请刷新该亚马逊标签页后再点击插件。");
  }
}

async function syncToErp() {
  if (!extractedPayload) return;

  const isIdealo = extractedPayload.mode === "idealo";
  if (isIdealo) {
    if (!Array.isArray(extractedPayload.prices) || extractedPayload.prices.length === 0) {
      return;
    }
  } else if (!Array.isArray(extractedPayload.items) || extractedPayload.items.length === 0) {
    return;
  }

  clearBanner();
  const researchId = el.researchSelect.value || undefined;
  if (researchId) {
    await chrome.storage.local.set({ [STORAGE_KEY_RESEARCH_ID]: researchId });
  }

  const originalText = el.syncBtn.textContent;
  el.syncBtn.disabled = true;
  el.syncBtn.textContent = "正在同步至 ERP...";

  try {
    if (isIdealo) {
      const res = await fetch(`${ERP_BASE_URL}/api/offsite-signals/idealo-push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          researchId,
          keyword: extractedPayload.keyword || "",
          prices: extractedPayload.prices,
          offerCount: extractedPayload.offerCount || extractedPayload.prices.length,
          sampleTitles: extractedPayload.sampleTitles || [],
          url: extractedPayload.url || "",
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `同步失败 (HTTP ${res.status})`);
      }

      showBanner(
        "success",
        `<strong>已同步 idealo.de 德国比价价格带至欧跨 ERP</strong><br/>` +
          `课题「${escapeHtml(data.researchName)}」：德国参考中位价已更新为 <strong>€${Number(
            data.medianPriceEur || 0
          ).toFixed(2)}</strong>（区间 €${Number(data.minPriceEur || 0).toFixed(2)}–€${Number(
            data.maxPriceEur || 0
          ).toFixed(2)}），已点亮 <strong>idealo.de</strong> 信号 · 最新综合评分 ${
            data.totalScore ?? "-"
          } 分`
      );

      await loadResearchList();
      return;
    }

    const res = await fetch(`${ERP_BASE_URL}/api/competitors/batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        researchId,
        site: extractedPayload.site,
        items: extractedPayload.items,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `同步失败 (HTTP ${res.status})`);
    }

    const transNote =
      data.translatedCount > 0
        ? ` · 已自动预译 ${data.translatedCount} 条中文字段`
        : "";

    showBanner(
      "success",
      `<strong>已成功同步至 ERP，切回工作台即可查看中文双语列表与评分</strong><br/>` +
        `课题「${escapeHtml(data.researchName)}」：新增 ${data.insertedCount} 条、更新 ${data.updatedCount} 条（共 ${data.totalCompetitors} 条样本 · Top3 垄断度 ${data.top3MonopolyPct}% · 最新评分 ${data.totalScore} 分${transNote}）`
    );

    // Refresh dropdown counts silently
    await loadResearchList();
  } catch (err) {
    showBanner(
      "error",
      `同步失败：${escapeHtml(err instanceof Error ? err.message : "请检查本地 ERP 是否运行在 localhost:3000")}`
    );
  } finally {
    el.syncBtn.textContent = originalText;
    updateSyncButtonState();
  }
}

el.researchSelect.addEventListener("change", () => {
  if (el.researchSelect.value) {
    chrome.storage.local.set({ [STORAGE_KEY_RESEARCH_ID]: el.researchSelect.value });
  }
});

el.syncBtn.addEventListener("click", syncToErp);
el.rescanBtn.addEventListener("click", scanActiveTab);

document.addEventListener("DOMContentLoaded", async () => {
  await Promise.all([loadResearchList(), scanActiveTab()]);
});
