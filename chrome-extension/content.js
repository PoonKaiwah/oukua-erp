(() => {
  // Prevent duplicate message listeners when injected programmatically via chrome.scripting
  if (window.__OUKUA_ERP_EXTRACTOR_INSTALLED__) {
    return;
  }
  window.__OUKUA_ERP_EXTRACTOR_INSTALLED__ = true;

  const MAX_SEARCH_ITEMS = 20;

  function detectSite(hostname) {
    const host = (hostname || window.location.hostname || "").toLowerCase();
    if (host.includes("idealo.de")) {
      return {
        site: "DE",
        currency: "EUR",
        mode: "idealo",
        siteLabel: "德国比价 (idealo.de)",
      };
    }
    if (host.includes("amazon.de")) {
      return { site: "DE", currency: "EUR", siteLabel: "德国站 (DE)" };
    }
    if (host.includes("amazon.co.uk")) {
      return { site: "UK", currency: "GBP", siteLabel: "英国站 (UK)" };
    }
    return null;
  }

  /**
   * Parse UK (£29.99, £1,299.50) and DE (34,99 €, € 34,99, 1.234,56 €) price text.
   */
  function parsePrice(rawText, defaultCurrency) {
    if (!rawText) return { price: 0, currency: defaultCurrency };
    const text = String(rawText).replace(/\u00a0/g, " ").trim();
    let currency = defaultCurrency;
    if (text.includes("£") || /\bGBP\b/i.test(text)) {
      currency = "GBP";
    } else if (text.includes("€") || /\bEUR\b/i.test(text)) {
      currency = "EUR";
    }

    const match = text.match(/\d[\d.,\s]*/);
    if (!match) return { price: 0, currency };

    let numStr = match[0].replace(/\s+/g, "").trim();
    if (numStr.includes(",") && numStr.includes(".")) {
      // Determine decimal separator by last occurrence
      if (numStr.lastIndexOf(",") > numStr.lastIndexOf(".")) {
        // DE: 1.234,56
        numStr = numStr.replace(/\./g, "").replace(",", ".");
      } else {
        // UK: 1,234.56
        numStr = numStr.replace(/,/g, "");
      }
    } else if (numStr.includes(",")) {
      // DE decimal (34,99) vs UK thousands (1,200)
      const parts = numStr.split(",");
      if (parts.length === 2 && parts[1].length <= 2) {
        numStr = `${parts[0]}.${parts[1]}`;
      } else {
        numStr = numStr.replace(/,/g, "");
      }
    }

    const parsed = Number.parseFloat(numStr);
    return {
      price: Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0,
      currency,
    };
  }

  /**
   * Parse rating text e.g. "4.6 out of 5 stars" or "4,6 von 5 Sternen"
   */
  function parseRating(rawText) {
    if (!rawText) return 0;
    const text = String(rawText).replace(/\u00a0/g, " ").trim();
    const match = text.match(/(\d(?:[.,]\d)?)\s*(?:out of|von|\/)\s*5/i) || text.match(/^(\d(?:[.,]\d)?)$/);
    if (!match) return 0;
    const val = Number.parseFloat(match[1].replace(",", "."));
    return Number.isFinite(val) && val >= 0 && val <= 5 ? Math.round(val * 10) / 10 : 0;
  }

  /**
   * Parse review count e.g. "1,234", "1.234", "456 ratings", "2.1K", "1,4 Tsd."
   */
  function parseReviewsCount(rawText) {
    if (!rawText) return 0;
    const text = String(rawText).replace(/\u00a0/g, " ").replace(/[()]/g, "").trim();

    // Compact format: 1.2K / 1,2 Tsd.
    const compactMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(k|tsd\.?|m|mio\.?)\b/i);
    if (compactMatch) {
      const base = Number.parseFloat(compactMatch[1].replace(",", "."));
      const unit = compactMatch[2].toLowerCase();
      if (Number.isFinite(base)) {
        if (unit.startsWith("m")) return Math.round(base * 1000000);
        return Math.round(base * 1000);
      }
    }

    const intMatch = text.match(/\d[\d.,\s]*/);
    if (!intMatch) return 0;
    const cleaned = intMatch[0].replace(/[.,\s]/g, "");
    const count = Number.parseInt(cleaned, 10);
    return Number.isFinite(count) && count >= 0 ? count : 0;
  }

  /**
   * Parse official UK/DE Amazon monthly sales badges:
   * - UK: "1K+ bought in past month", "400+ bought in past month", "1.5K+ bought in past month"
   * - DE: "1000+ Mal im letzten Monat gekauft", "500+ Mal im letzten Monat gekauft", "1 Tsd.+ Mal im letzten Monat gekauft"
   */
  function parseOfficialMonthlySales(rawText) {
    if (!rawText) return null;
    const text = String(rawText).replace(/\u00a0/g, " ").replace(/\s+/g, " ");

    // UK pattern
    const ukMatch = text.match(/(\d+(?:[.,]\d+)?)\s*([KM])?\+?\s*bought in past month/i);
    if (ukMatch) {
      let num = Number.parseFloat(ukMatch[1].replace(",", "."));
      const unit = (ukMatch[2] || "").toUpperCase();
      if (unit === "K") num *= 1000;
      else if (unit === "M") num *= 1000000;
      else if (/^\d{1,3}[.,]\d{3}$/.test(ukMatch[1])) {
        num = Number.parseInt(ukMatch[1].replace(/[.,]/g, ""), 10);
      }
      if (Number.isFinite(num) && num > 0) return Math.round(num);
    }

    // DE pattern
    const deMatch = text.match(
      /(\d+(?:[.,]\d+)?)\s*(Tsd\.?|K|Mio\.?)?\+?\s*(?:Mal\s+)?im letzten Monat gekauft/i
    );
    if (deMatch) {
      let num;
      const unit = (deMatch[2] || "").toLowerCase();
      if (unit.startsWith("tsd") || unit === "k") {
        num = Number.parseFloat(deMatch[1].replace(",", ".")) * 1000;
      } else if (unit.startsWith("mio")) {
        num = Number.parseFloat(deMatch[1].replace(",", ".")) * 1000000;
      } else if (/^\d{1,3}\.\d{3}$/.test(deMatch[1])) {
        num = Number.parseInt(deMatch[1].replace(/\./g, ""), 10);
      } else {
        num = Number.parseFloat(deMatch[1].replace(",", "."));
      }
      if (Number.isFinite(num) && num > 0) return Math.round(num);
    }

    return null;
  }

  /**
   * Conservative fallback monthly sales estimate when Amazon hides the bought-in-past-month badge.
   */
  function estimateSalesFromReviews(reviewsCount) {
    const r = Math.max(0, Number(reviewsCount) || 0);
    if (r === 0) return 30;
    if (r < 30) return Math.max(20, Math.round(r * 1.1));
    if (r < 300) return Math.round(r * 0.55);
    if (r < 2000) return Math.round(r * 0.35);
    return Math.min(1500, Math.round(r * 0.22));
  }

  /**
   * Parse multi-seller / offers count on UK and DE Amazon pages:
   * - UK: "4 used & new offers", "New (5) from", "Other sellers on Amazon ... 3 offers", "More Buying Choices ... (6 new offers)"
   * - DE: "5 Angebote ab", "Neu (4) ab", "Andere Verkäufer auf Amazon ... 3 Angebote", "Weitere Kaufoptionen ... (7 gebrauchte und neue Angebote)"
   * Defaults to 1 when no multi-seller hint is present.
   */
  function parseSellersCount(rawText) {
    if (!rawText) return 1;
    const text = String(rawText).replace(/\u00a0/g, " ").replace(/\s+/g, " ");

    const patterns = [
      // UK: "5 used & new offers" / "4 new offers" / "3 offers from"
      /\b(\d{1,3})\s+(?:used\s*(?:&|and)\s*new|new|used)\s+offers?\b/i,
      /\b(\d{1,3})\s+offers?\s+(?:from|starting)\b/i,
      /\bNew\s*(?:&\s*Used\s*)?\((\d{1,3})\)\s*from\b/i,
      /\bMore\s+Buying\s+Choices[\s\S]{0,60}?\((\d{1,3})\s+[^)]*offers?\)/i,
      /\bOther\s+sellers\s+on\s+Amazon[\s\S]{0,80}?(\d{1,3})\s+(?:new|used|offers?|sellers?)\b/i,
      /\bCompare\s+(\d{1,3})\s+sellers?\b/i,
      // DE: "5 gebrauchte und neue Angebote" / "4 neue Angebote" / "3 Angebote ab"
      /\b(\d{1,3})\s+(?:gebrauchte\s*(?:&|und)\s*neue\s+|neue\s+|gebrauchte\s+)?Angebote?\b/i,
      /\bNeu\s*(?:&\s*Gebraucht\s*)?\((\d{1,3})\)\s*ab\b/i,
      /\bWeitere\s+Kaufoptionen[\s\S]{0,60}?\((\d{1,3})\s+[^)]*Angebote?\)/i,
      /\bAndere\s+Verkäufer(?:\s+auf\s+Amazon)?[\s\S]{0,80}?(\d{1,3})\s*(?:Angebote?|ab|Verkäufer)/i,
    ];

    for (const regex of patterns) {
      const m = text.match(regex);
      if (m) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n >= 1 && n <= 200) {
          return n;
        }
      }
    }

    // "2 more offers" / "2 weitere Angebote" -> Buy Box + N
    const moreMatch = text.match(
      /\b(\d{1,3})\s+(?:more\s+offers?|other\s+sellers?|weitere\s+Angebote?|andere\s+Verkäufer)\b/i
    );
    if (moreMatch) {
      const n = Number.parseInt(moreMatch[1], 10);
      if (Number.isFinite(n) && n >= 1 && n <= 200) {
        return n + 1;
      }
    }

    return 1;
  }

  function cleanBrand(rawBrand, title) {
    let b = String(rawBrand || "")
      .replace(/\u00a0/g, " ")
      .replace(/^Visit the\s+/i, "")
      .replace(/\s+Store$/i, "")
      .replace(/^Besuche den\s+/i, "")
      .replace(/-Store$/i, "")
      .replace(/^(Brand|Marke)\s*:\s*/i, "")
      .trim();

    if (
      b &&
      b.length >= 2 &&
      b.length <= 40 &&
      !/^(sponsored|gesponsert|amazon|unknown)$/i.test(b)
    ) {
      return b;
    }

    const t = String(title || "").trim();
    if (!t) return "";
    const first = t.split(/[\s\-|,–—()[\]]+/)[0]?.trim() || "";
    if (first.length >= 2 && first.length <= 24 && !/^\d+$/.test(first)) {
      return first;
    }
    return "";
  }

  function isSponsoredCard(card) {
    if (!card) return true;
    if (card.classList.contains("AdHolder")) return true;
    if (
      card.querySelector(
        ".puis-sponsored-label-text, .s-sponsored-label-text, [data-component-type='sp-sponsored-result']"
      )
    ) {
      return true;
    }

    const labelCandidates = card.querySelectorAll(
      "span.a-color-secondary, a.puis-label-popover, span[aria-label], a[aria-label]"
    );
    for (const el of labelCandidates) {
      const txt = (el.textContent || "").trim();
      const aria = (el.getAttribute("aria-label") || "").trim();
      if (/^(Sponsored|Gesponsert|Anzeige)$/i.test(txt)) return true;
      if (/^(Sponsored|Gesponsert)\b/i.test(aria)) return true;
    }

    return false;
  }

  /**
   * Extract marketing & Prime badges from a search result card (UK & DE).
   */
  function extractSearchCardBadges(card) {
    const badges = new Set();
    const badgeTexts = Array.from(
      card.querySelectorAll('.a-badge-text, [data-cy="badge-recipe"] span, .puis-badge-text')
    )
      .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);

    for (const txt of badgeTexts) {
      if (/best\s*seller|bestseller/i.test(txt)) badges.add("Best Seller");
      if (/amazon'?s\s*choice|amazons?\s*tipp/i.test(txt))
        badges.add("Amazon's Choice");
      if (/new\s*release|neuerscheinung/i.test(txt)) badges.add("New Release");
    }
    if (
      card.querySelector(
        'i.a-icon-prime, span[aria-label*="Amazon Prime"], .s-prime'
      )
    ) {
      badges.add("Prime");
    }
    return Array.from(badges);
  }

  /**
   * Extract active category / subcategory label on an Amazon search results page.
   */
  function detectSearchPageSubCategory() {
    const selectedNav =
      document.querySelector("#departments span.a-text-bold") ||
      document.querySelector("#s-refinements span.a-text-bold");
    const navText = (selectedNav?.textContent || "").replace(/\s+/g, " ").trim();
    if (
      navText &&
      navText.length >= 2 &&
      navText.length <= 80 &&
      !/^(any department|all departments|alle kategorien|department|kategorie)$/i.test(
        navText
      )
    ) {
      return navText;
    }
    const dropdown = document.querySelector("#searchDropdownBox option:checked");
    const ddText = (dropdown?.textContent || "").replace(/\s+/g, " ").trim();
    if (
      ddText &&
      ddText.length >= 2 &&
      !/^(all departments|alle kategorien|search alias)$/i.test(ddText)
    ) {
      return ddText;
    }
    return "";
  }

  function extractSearchMode(siteInfo) {
    const cards = Array.from(
      document.querySelectorAll('div[data-component-type="s-search-result"][data-asin]')
    );
    const items = [];
    const seenAsins = new Set();
    let sponsoredSkipped = 0;
    const pageSubCategory = detectSearchPageSubCategory();

    for (const card of cards) {
      if (items.length >= MAX_SEARCH_ITEMS) break;

      const asin = (card.getAttribute("data-asin") || "").trim().toUpperCase();
      if (!/^[A-Z0-9]{10}$/.test(asin) || seenAsins.has(asin)) continue;

      if (isSponsoredCard(card)) {
        sponsoredSkipped += 1;
        continue;
      }

      // Title
      const titleEl =
        card.querySelector('[data-cy="title-recipe"] h2 span') ||
        card.querySelector("h2 a span") ||
        card.querySelector("h2 span") ||
        card.querySelector("h2");
      const title = (titleEl?.textContent || "").replace(/\s+/g, " ").trim();
      if (!title || title.length < 3) continue;

      // Brand (Amazon sometimes places brand in a compact h2/h5 line above title)
      let rawBrand = "";
      const brandEl =
        card.querySelector("h5.s-line-clamp-1 span") ||
        card.querySelector('[data-cy="title-recipe"] .a-row.a-color-secondary span.a-size-base-plus') ||
        card.querySelector(".s-title-instructions-style .a-row.a-size-base.a-color-secondary span");
      if (brandEl) {
        const candidate = (brandEl.textContent || "").trim();
        if (candidate && candidate !== title && !/^(Sponsored|Gesponsert|by|von)$/i.test(candidate)) {
          rawBrand = candidate;
        }
      }
      const brand = cleanBrand(rawBrand, title);

      // Price (ignore struck-through list prices)
      let priceText = "";
      const priceEl =
        card.querySelector('.a-price:not([data-a-strike="true"]) .a-offscreen') ||
        card.querySelector('[data-cy="price-recipe"] .a-price .a-offscreen') ||
        card.querySelector(".a-price .a-offscreen");
      if (priceEl) {
        priceText = priceEl.textContent || "";
      } else {
        const whole = card.querySelector('.a-price:not([data-a-strike="true"]) .a-price-whole')?.textContent || "";
        const frac = card.querySelector('.a-price:not([data-a-strike="true"]) .a-price-fraction')?.textContent || "";
        const sym = card.querySelector('.a-price:not([data-a-strike="true"]) .a-price-symbol')?.textContent || "";
        if (whole) {
          priceText = `${sym}${whole.replace(/[.,]$/, "")}.${frac || "00"}`;
        }
      }
      const { price, currency } = parsePrice(priceText, siteInfo.currency);

      // Rating
      const ratingEl =
        card.querySelector('[data-cy="reviews-ratings-slot"] .a-icon-alt') ||
        card.querySelector("i.a-icon-star-small span.a-icon-alt") ||
        card.querySelector("i.a-icon-star span.a-icon-alt") ||
        card.querySelector('[aria-label*="out of 5"], [aria-label*="von 5"]');
      const rating = parseRating(ratingEl?.textContent || ratingEl?.getAttribute("aria-label") || "");

      // Reviews count
      let reviewsCount = 0;
      const reviewCandidates = card.querySelectorAll(
        '[data-cy="reviews-block"] a[href*="customerReviews"] span, a[href*="customerReviews"] span.s-underline-text, a[href*="customerReviews"] span.a-size-base, span[aria-label]'
      );
      for (const el of reviewCandidates) {
        const txt = (el.textContent || "").trim();
        const aria = (el.getAttribute("aria-label") || "").trim();
        if (txt && /^[\d.,\s()KMTsd]+$/i.test(txt) && !txt.includes("£") && !txt.includes("€")) {
          const parsed = parseReviewsCount(txt);
          if (parsed > 0) {
            reviewsCount = parsed;
            break;
          }
        }
        if (/(\d[\d.,]*)\s*(ratings|Bewertungen|Rezensionen)/i.test(aria)) {
          const parsed = parseReviewsCount(aria);
          if (parsed > 0) {
            reviewsCount = parsed;
            break;
          }
        }
      }

      // Monthly sales (official UK/DE text, else conservative estimate)
      const cardText = card.innerText || card.textContent || "";
      const officialSales = parseOfficialMonthlySales(cardText);
      const monthlySales = officialSales !== null ? officialSales : estimateSalesFromReviews(reviewsCount);
      const salesSource = officialSales !== null ? "official" : "estimated";

      // Sellers count (UK offers / DE Angebote)
      const secondaryOfferText =
        card.querySelector('[data-cy="secondary-offer-recipe"]')?.textContent ||
        cardText;
      const sellersCount = Math.max(
        parseSellersCount(secondaryOfferText),
        parseSellersCount(cardText)
      );

      // Image URL
      const imgEl = card.querySelector("img.s-image");
      const imageUrl = (imgEl?.getAttribute("src") || "").trim();

      // Badges (Best Seller / Amazon's Choice / New Release / Prime)
      const listingBadges = extractSearchCardBadges(card);

      seenAsins.add(asin);
      items.push({
        site: siteInfo.site,
        asin,
        title,
        brand,
        price,
        currency,
        monthly_sales: monthlySales,
        reviews_count: reviewsCount,
        rating,
        sellers_count: sellersCount,
        image_url: imageUrl,
        sub_category: pageSubCategory,
        listing_badges: listingBadges,
        sales_source: salesSource,
      });
    }

    return {
      mode: "search",
      site: siteInfo.site,
      siteLabel: siteInfo.siteLabel,
      currency: siteInfo.currency,
      url: window.location.href,
      sponsoredSkipped,
      items,
    };
  }

  /**
   * Parse dimensions string like "26.5 x 12.4 x 8.2 cm", "26,5 x 12,4 x 8,2 cm; 420 g", or "10.2 x 4.5 x 3.1 inches"
   */
  function parseDimensionsText(rawText) {
    if (!rawText) return null;
    const text = String(rawText)
      .replace(/\u200e|\u200f|\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const match = text.match(
      /(\d+(?:[.,]\d+)?)\s*(?:cm|mm|m|in|inch|inches|")?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:cm|mm|m|in|inch|inches|")?\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(cm|mm|m|inches|inch|in|")?/i
    );
    if (!match) return null;

    let a = Number.parseFloat(match[1].replace(",", "."));
    let b = Number.parseFloat(match[2].replace(",", "."));
    let c = Number.parseFloat(match[3].replace(",", "."));
    if (![a, b, c].every((n) => Number.isFinite(n) && n > 0)) return null;

    const unit = (match[4] || (text.match(/\b(cm|mm|inches|inch|in)\b/i)?.[1] || "cm")).toLowerCase();
    let factor = 1;
    if (unit === "mm") factor = 0.1;
    else if (unit === "m") factor = 100;
    else if (unit.startsWith("in") || unit === '"') factor = 2.54;

    const dims = [a * factor, b * factor, c * factor]
      .map((n) => Math.round(n * 10) / 10)
      .sort((x, y) => y - x);

    return {
      length_cm: dims[0],
      width_cm: dims[1],
      height_cm: dims[2],
    };
  }

  /**
   * Parse weight text like "420 g", "0.45 kg", "0,45 Kilogramm", "1.2 pounds", "14.5 ounces"
   */
  function parseWeightText(rawText) {
    if (!rawText) return 0;
    const text = String(rawText)
      .replace(/\u200e|\u200f|\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const match = text.match(
      /(\d+(?:[.,]\d+)?)\s*(kilograms?|kilogramm|kg|grams?|gramm|g|pounds?|lbs?|ounces?|oz)\b/i
    );
    if (!match) return 0;

    const val = Number.parseFloat(match[1].replace(",", "."));
    if (!Number.isFinite(val) || val <= 0) return 0;

    const unit = match[2].toLowerCase();
    let grams = val;
    if (unit.startsWith("kg") || unit.startsWith("kilogram")) grams = val * 1000;
    else if (unit.startsWith("lb") || unit.startsWith("pound")) grams = val * 453.592;
    else if (unit.startsWith("oz") || unit.startsWith("ounce")) grams = val * 28.3495;

    return Math.round(grams);
  }

  /**
   * Parse English & German Amazon Date First Available into YYYY-MM-DD.
   * Supports "20 Oct. 2026", "20. Oktober 2026", "October 20, 2026", "20.10.2026", "20/10/2026", ISO.
   */
  function parseListingDate(rawText) {
    if (!rawText) return "";
    const text = String(rawText)
      .replace(/\u200e|\u200f|\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const months = {
      jan: "01", january: "01", januar: "01",
      feb: "02", february: "02", februar: "02",
      mar: "03", march: "03", märz: "03", maerz: "03", mär: "03",
      apr: "04", april: "04",
      may: "05", mai: "05",
      jun: "06", june: "06", juni: "06",
      jul: "07", july: "07", juli: "07",
      aug: "08", august: "08",
      sep: "09", sept: "09", september: "09",
      oct: "10", october: "10", okt: "10", oktober: "10",
      nov: "11", november: "11",
      dec: "12", december: "12", dez: "12", dezember: "12",
    };

    // ISO date YYYY-MM-DD
    const iso = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (iso) {
      return `${iso[1]}-${String(iso[2]).padStart(2, "0")}-${String(iso[3]).padStart(2, "0")}`;
    }

    // "20 Oct. 2026" / "20. Oktober 2026" / "15. März 2025"
    const dmy = text.match(/(\d{1,2})\.?\s+([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{4})/);
    if (dmy) {
      const m = months[dmy[2].toLowerCase()];
      if (m) return `${dmy[3]}-${m}-${String(dmy[1]).padStart(2, "0")}`;
    }

    // "October 20, 2026" / "Oct. 20, 2026"
    const mdy = text.match(/([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
    if (mdy) {
      const m = months[mdy[1].toLowerCase()];
      if (m) return `${mdy[3]}-${m}-${String(mdy[2]).padStart(2, "0")}`;
    }

    // Numeric European DD.MM.YYYY or DD/MM/YYYY
    const dmyNum = text.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
    if (dmyNum) {
      const day = Number.parseInt(dmyNum[1], 10);
      const mon = Number.parseInt(dmyNum[2], 10);
      if (day >= 1 && day <= 31 && mon >= 1 && mon <= 12) {
        return `${dmyNum[3]}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }

    return "";
  }

  /**
   * Parse BSR rank & deepest subcategory from UK/DE Best Sellers Rank text:
   * - UK: "#1,234 in Home & Kitchen (See Top 100...) #14 in Dish Drying Mats"
   * - DE: "Nr. 1.234 in Küche, Haushalt & Wohnen (Siehe Top 100...) Nr. 14 in Abtropfmatten"
   */
  function parseBsrAndSubCategory(rawText) {
    if (!rawText) return { bsrRank: null, subCategory: "" };
    const text = String(rawText)
      .replace(/\u200e|\u200f|\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const matches = [];
    const regex = /(?:#|Nr\.?\s*)([\d.,]+)\s+in\s+([^(\n#]+?)(?=\s*(?:\(|#|Nr\.|$))/gi;
    let m;
    while ((m = regex.exec(text)) !== null) {
      const rankNum = Number.parseInt(m[1].replace(/[.,\s]/g, ""), 10);
      const catName = String(m[2] || "")
        .replace(/\s+(?:See Top|Siehe Top).*$/i, "")
        .trim();
      if (Number.isFinite(rankNum) && rankNum > 0 && catName.length >= 2) {
        matches.push({ rank: rankNum, category: catName });
      }
    }

    if (matches.length === 0) return { bsrRank: null, subCategory: "" };
    // Deepest/last rank entry is the most specific subcategory
    const deepest = matches[matches.length - 1];
    return {
      bsrRank: deepest.rank,
      subCategory: deepest.category.slice(0, 140),
    };
  }

  function extractDetailBreadcrumbSubCategory() {
    const links = Array.from(
      document.querySelectorAll("#wayfinding-breadcrumbs_feature_div ul li a")
    )
      .map((a) => (a.textContent || "").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    return links.length > 0 ? links[links.length - 1].slice(0, 140) : "";
  }

  function extractDetailBadges() {
    const badges = new Set();
    const acEl = document.querySelector(
      "#acBadge_feature_div, .ac-badge-wrapper, [data-csa-c-slot-id='acBadge']"
    );
    if (acEl && /choice|tipp/i.test(acEl.textContent || "")) {
      badges.add("Amazon's Choice");
    }

    const badgeNodes = document.querySelectorAll(
      ".badge-wrapper, #zeitgeistBadge_feature_div, .p13n-best-seller-badge, .a-badge-text"
    );
    for (const node of badgeNodes) {
      const txt = (node.textContent || "").trim();
      if (/best\s*seller|bestseller|#1\s*best/i.test(txt)) {
        badges.add("Best Seller");
      }
      if (/new\s*release|neuerscheinung/i.test(txt)) {
        badges.add("New Release");
      }
      if (/amazon'?s\s*choice|amazons?\s*tipp/i.test(txt)) {
        badges.add("Amazon's Choice");
      }
    }

    if (
      document.querySelector(
        '#primeExclusiveBadge, #bbop-sbbop-container, #deliveryBlockMessage i.a-icon-prime, #buybox i.a-icon-prime'
      )
    ) {
      badges.add("Prime");
    }

    if (
      document.querySelector(
        "#aplus, #aplus_feature_div .aplus-v2, #aplusBrandStory_feature_div .apm-brand-story-carousel"
      )
    ) {
      badges.add("A+");
    }

    if (
      document.querySelector(
        ".vse-video-container, #videoCount, li.videoThumbnail, .videoBlockIngress"
      )
    ) {
      badges.add("Video");
    }

    return Array.from(badges);
  }

  function extractDetailSpecs() {
    const pairs = [];

    // 1. Standard Amazon spec tables
    const rows = document.querySelectorAll(
      "#productDetails_detailBullets_sections1 tr, #productDetails_techSpec_section_1 tr, #productDetails_techSpec_section_2 tr, #productDetails_db_sections tr, #prodDetails tr, #productOverview_feature_div tr"
    );
    for (const row of rows) {
      const key = (row.querySelector("th, td:first-child")?.textContent || "")
        .replace(/\u200e|\u200f|\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const val = (row.querySelector("td:last-child")?.textContent || "")
        .replace(/\u200e|\u200f|\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (key && val) pairs.push([key, val]);
    }

    // 2. Detail bullets list (#detailBullets_feature_div)
    const bullets = document.querySelectorAll(
      "#detailBullets_feature_div li, #detailBulletsWrapper_feature_div li"
    );
    for (const li of bullets) {
      const text = (li.textContent || "")
        .replace(/\u200e|\u200f|\u00a0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const colonIdx = text.indexOf(":");
      if (colonIdx > 1) {
        const key = text.slice(0, colonIdx).trim();
        const val = text.slice(colonIdx + 1).trim();
        if (key && val) pairs.push([key, val]);
      }
    }

    let packageDims = null;
    let productDims = null;
    let packageWeightG = 0;
    let productWeightG = 0;
    let brandFromTable = "";
    let listingDate = "";
    let bsrRank = null;
    let subCategory = "";
    const techSpecLines = [];

    for (const [rawKey, rawVal] of pairs) {
      const k = rawKey.toLowerCase();
      if (techSpecLines.length < 18 && rawVal.length <= 160) {
        techSpecLines.push(`${rawKey}: ${rawVal}`);
      }

      if (!brandFromTable && (k === "brand" || k === "marke" || k === "brand name")) {
        brandFromTable = rawVal;
      }

      if (
        !listingDate &&
        (k.includes("date first available") ||
          k.includes("im angebot von amazon") ||
          k.includes("im angebot seit") ||
          k.includes("erscheinungsdatum"))
      ) {
        listingDate = parseListingDate(rawVal);
      }

      if (
        !subCategory &&
        (k.includes("best sellers rank") ||
          k.includes("bestseller-rang") ||
          k.includes("bestsellerrang"))
      ) {
        const parsedBsr = parseBsrAndSubCategory(rawVal);
        if (parsedBsr.subCategory) {
          subCategory = parsedBsr.subCategory;
          bsrRank = parsedBsr.bsrRank;
        }
      }

      if (k.includes("package dimensions") || k.includes("verpackungsabmessungen")) {
        const d = parseDimensionsText(rawVal);
        if (d) packageDims = d;
        const embeddedWeight = rawVal.includes(";")
          ? parseWeightText(rawVal.split(";").slice(1).join(" "))
          : 0;
        if (embeddedWeight > 0) packageWeightG = embeddedWeight;
      } else if (
        k.includes("product dimensions") ||
        k.includes("item dimensions") ||
        k.includes("produktabmessungen") ||
        k.includes("artikelabmessungen") ||
        k.includes("abmessungen") ||
        k.includes("dimensions")
      ) {
        const d = parseDimensionsText(rawVal);
        if (d && !productDims) productDims = d;
        const embeddedWeight = rawVal.includes(";")
          ? parseWeightText(rawVal.split(";").slice(1).join(" "))
          : 0;
        if (embeddedWeight > 0 && !productWeightG) productWeightG = embeddedWeight;
      }

      if (k.includes("package weight") || k.includes("verpackungsgewicht")) {
        const w = parseWeightText(rawVal);
        if (w > 0) packageWeightG = w;
      } else if (
        k.includes("item weight") ||
        k.includes("product weight") ||
        k.includes("artikelgewicht") ||
        k.includes("produktgewicht") ||
        k === "weight" ||
        k === "gewicht"
      ) {
        const w = parseWeightText(rawVal);
        if (w > 0 && !productWeightG) productWeightG = w;
      }
    }

    // Fallback scan over full detail container text for Date First Available / Im Angebot seit
    if (!listingDate) {
      const detailText = (
        document.querySelector("#detailBulletsWrapper_feature_div")?.innerText ||
        document.querySelector("#prodDetails")?.innerText ||
        ""
      ).replace(/\s+/g, " ");
      const dateMatch = detailText.match(
        /(?:Date First Available|Im Angebot von Amazon(?:\.de)? seit|Im Angebot seit)\s*[:：]?\s*([0-9A-Za-zÄÖÜäöüß.,/\-\s]{6,28})/i
      );
      if (dateMatch) {
        listingDate = parseListingDate(dateMatch[1]);
      }
    }

    if (!subCategory) {
      subCategory = extractDetailBreadcrumbSubCategory();
    }

    const dims = packageDims || productDims;
    const weightG = packageWeightG || productWeightG;

    return {
      length_cm: dims ? dims.length_cm : 0,
      width_cm: dims ? dims.width_cm : 0,
      height_cm: dims ? dims.height_cm : 0,
      weight_g: weightG,
      brandFromTable,
      listing_date: listingDate,
      sub_category: subCategory,
      bsr_rank: bsrRank,
      tech_specs: techSpecLines.join(" | ").slice(0, 1800),
    };
  }

  function extractDetailMode(siteInfo) {
    const urlMatch = window.location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
    const asinInput = document.querySelector("input#ASIN")?.value;
    const asin = (urlMatch?.[1] || asinInput || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(asin)) {
      return {
        mode: "detail",
        site: siteInfo.site,
        siteLabel: siteInfo.siteLabel,
        currency: siteInfo.currency,
        url: window.location.href,
        items: [],
      };
    }

    const title = (document.querySelector("#productTitle")?.textContent || "")
      .replace(/\s+/g, " ")
      .trim();

    const specs = extractDetailSpecs();

    const rawBrand =
      specs.brandFromTable ||
      document.querySelector("tr.po-brand td:last-child")?.textContent ||
      document.querySelector("#bylineInfo")?.textContent ||
      "";
    const brand = cleanBrand(rawBrand, title);

    // Price
    const priceEl =
      document.querySelector('#corePriceDisplay_desktop_feature_div .a-price:not([data-a-strike="true"]) .a-offscreen') ||
      document.querySelector('#corePrice_feature_div .a-price:not([data-a-strike="true"]) .a-offscreen') ||
      document.querySelector(".apexPriceToPay .a-offscreen") ||
      document.querySelector("#priceblock_ourprice") ||
      document.querySelector("#priceblock_dealprice") ||
      document.querySelector('.a-price:not([data-a-strike="true"]) .a-offscreen');
    const { price, currency } = parsePrice(priceEl?.textContent || "", siteInfo.currency);

    // Rating
    const ratingEl =
      document.querySelector("#acrPopover .a-icon-alt") ||
      document.querySelector("#acrPopover") ||
      document.querySelector('[data-hook="rating-out-of-text"]');
    const rating = parseRating(
      ratingEl?.textContent || ratingEl?.getAttribute("title") || ""
    );

    // Reviews count
    const reviewsEl =
      document.querySelector("#acrCustomerReviewText") ||
      document.querySelector('[data-hook="total-review-count"]');
    const reviewsCount = parseReviewsCount(reviewsEl?.textContent || "");

    // Monthly sales
    const socialProofText =
      document.querySelector("#social-proofing-faceout-title-tk_bought")?.textContent ||
      document.querySelector("#socialProofingAsinFaceout_feature_div")?.textContent ||
      document.querySelector("#centerCol")?.innerText ||
      "";
    const officialSales = parseOfficialMonthlySales(socialProofText);
    const monthlySales = officialSales !== null ? officialSales : estimateSalesFromReviews(reviewsCount);
    const salesSource = officialSales !== null ? "official" : "estimated";

    // Sellers count on /dp/ detail page (Other sellers / Andere Verkäufer / AOD widget)
    const offerWidgetsText = [
      document.querySelector("#olpLinkWidget_feature_div")?.textContent || "",
      document.querySelector("#dynamic-aod-ingress-box")?.textContent || "",
      document.querySelector("#aod-ingress-link")?.textContent || "",
      document.querySelector("#moreBuyingChoices_feature_div")?.textContent || "",
      document.querySelector("#mbc")?.textContent || "",
      document.querySelector("#rightCol")?.innerText || "",
    ].join(" ");
    let sellersCount = parseSellersCount(offerWidgetsText);
    if (sellersCount === 1) {
      const mbcRows = document.querySelectorAll(
        "#mbc .mbc-offer-row, #moreBuyingChoices_feature_div .mbc-offer-row"
      );
      if (mbcRows.length > 0) {
        sellersCount = mbcRows.length + 1;
      }
    }

    // Image
    const imgEl =
      document.querySelector("#landingImage") ||
      document.querySelector("#imgBlkFront") ||
      document.querySelector("#main-image-container img");
    const imageUrl = (
      imgEl?.getAttribute("data-old-hires") ||
      imgEl?.getAttribute("src") ||
      ""
    ).trim();

    // Bullet points (for high-frequency material & selling point extraction)
    const bulletPoints = Array.from(
      document.querySelectorAll("#feature-bullets ul li span.a-list-item")
    )
      .map((el) => (el.textContent || "").replace(/\s+/g, " ").trim())
      .filter((t) => t.length >= 6)
      .slice(0, 6)
      .join(" | ")
      .slice(0, 1800);

    // Listing Badges (Best Seller / Amazon's Choice / New Release / Prime / A+ / Video)
    const listingBadges = extractDetailBadges();

    // Extract up to 20 1–3 star critical reviews directly from Amazon UK/DE product detail page
    const criticalReviews = [];
    const seenReviewKeys = new Set();
    const reviewEls = document.querySelectorAll(
      '[data-hook="review"], div[id^="customer_review-"], li[data-hook="review"]'
    );
    for (const rev of reviewEls) {
      if (criticalReviews.length >= 20) break;
      const starText =
        rev.querySelector('[data-hook="review-star-rating"] .a-icon-alt, [data-hook="cmps-review-star-rating"] .a-icon-alt, i.review-rating .a-icon-alt')
          ?.textContent || "";
      const stars = parseRating(starText);
      if (stars <= 0 || stars > 3.0) continue;
      const revTitle = (
        rev.querySelector('[data-hook="review-title"] span:not(.a-icon-alt), [data-hook="review-title"]')
          ?.textContent || ""
      )
        .replace(/\s+/g, " ")
        .trim();
      const revBody = (
        rev.querySelector('[data-hook="review-body"] span, [data-hook="review-body"]')
          ?.textContent || ""
      )
        .replace(/\s+/g, " ")
        .trim();
      const combined = `[${stars}★] ${revTitle ? `${revTitle}: ` : ""}${revBody}`.slice(
        0,
        360
      );
      if (combined.length < 10) continue;
      const dedupeKey = combined.toLowerCase().slice(0, 60);
      if (seenReviewKeys.has(dedupeKey)) continue;
      seenReviewKeys.add(dedupeKey);
      criticalReviews.push(combined);
    }

    const item = {
      site: siteInfo.site,
      asin,
      title: title || `${brand || "Amazon"} ${asin}`,
      brand,
      price,
      currency,
      monthly_sales: monthlySales,
      reviews_count: reviewsCount,
      rating,
      sellers_count: sellersCount,
      image_url: imageUrl,
      weight_g: specs.weight_g,
      length_cm: specs.length_cm,
      width_cm: specs.width_cm,
      height_cm: specs.height_cm,
      listing_date: specs.listing_date,
      sub_category: specs.sub_category,
      bsr_rank: specs.bsr_rank,
      listing_badges: listingBadges,
      bullet_points: bulletPoints,
      tech_specs: specs.tech_specs,
      critical_reviews: criticalReviews,
      sales_source: salesSource,
    };

    return {
      mode: "detail",
      site: siteInfo.site,
      siteLabel: siteInfo.siteLabel,
      currency,
      url: window.location.href,
      hasDimensions:
        specs.weight_g > 0 ||
        (specs.length_cm > 0 && specs.width_cm > 0 && specs.height_cm > 0),
      items: [item],
    };
  }

  function computeMedian(sortedNums) {
    if (!sortedNums || sortedNums.length === 0) return 0;
    const mid = Math.floor(sortedNums.length / 2);
    if (sortedNums.length % 2 === 1) {
      return sortedNums[mid];
    }
    return Math.round(((sortedNums[mid - 1] + sortedNums[mid]) / 2) * 100) / 100;
  }

  function extractIdealoMode(siteInfo) {
    const rawPrices = [];
    const sampleTitles = [];
    const seenTitleKeys = new Set();
    let offerCount = 0;
    let usedJsonLd = false;
    let usedDom = false;

    const addPrice = (val) => {
      const n = Number(val);
      // Filter out < €3 accessories / shipping / noise
      if (Number.isFinite(n) && n >= 3 && n <= 25000) {
        rawPrices.push(Math.round(n * 100) / 100);
      }
    };

    const addTitle = (raw) => {
      const t = String(raw || "").replace(/\s+/g, " ").trim();
      if (!t || t.length < 4 || t.length > 180) return;
      const key = t.toLowerCase().slice(0, 60);
      if (seenTitleKeys.has(key)) return;
      seenTitleKeys.add(key);
      if (sampleTitles.length < 12) sampleTitles.push(t);
    };

    const parseOfferObject = (offer) => {
      if (!offer || typeof offer !== "object") return;
      if (Array.isArray(offer)) {
        for (const item of offer) parseOfferObject(item);
        return;
      }
      if (offer.offerCount !== undefined) {
        const c = Number.parseInt(String(offer.offerCount), 10);
        if (Number.isFinite(c) && c > 0) offerCount += c;
      }
      if (offer.price !== undefined) {
        addPrice(parsePrice(String(offer.price), "EUR").price);
        usedJsonLd = true;
      }
      if (offer.lowPrice !== undefined) {
        addPrice(parsePrice(String(offer.lowPrice), "EUR").price);
        usedJsonLd = true;
      }
      if (offer.highPrice !== undefined) {
        addPrice(parsePrice(String(offer.highPrice), "EUR").price);
        usedJsonLd = true;
      }
      if (Array.isArray(offer.offers)) {
        offerCount = Math.max(offerCount, offer.offers.length);
        for (const sub of offer.offers) parseOfferObject(sub);
      }
    };

    const walkJsonLdNode = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) walkJsonLdNode(item);
        return;
      }
      const rawType = node["@type"];
      const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
      const typeStr = types.map((t) => String(t).toLowerCase()).join(" ");

      if (typeStr.includes("product")) {
        if (node.name) addTitle(node.name);
        if (node.offers) {
          parseOfferObject(node.offers);
          if (!offerCount) offerCount += 1;
        }
      } else if (typeStr.includes("itemlist") && Array.isArray(node.itemListElement)) {
        for (const el of node.itemListElement) {
          if (el && typeof el === "object") {
            if (el.name) addTitle(el.name);
            if (el.item) walkJsonLdNode(el.item);
            if (el.offers) parseOfferObject(el.offers);
          }
        }
      }

      if (Array.isArray(node["@graph"])) {
        for (const g of node["@graph"]) walkJsonLdNode(g);
      }
    };

    // 1. Priority: JSON-LD structured data (Product / ItemList)
    const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const sc of ldScripts) {
      const txt = (sc.textContent || "").trim();
      if (!txt) continue;
      try {
        const parsed = JSON.parse(txt);
        walkJsonLdNode(parsed);
      } catch {
        // Ignore malformed JSON-LD block
      }
    }

    // 2. Fallback / Supplement: DOM search result cards & offer rows
    if (rawPrices.length < 3 || sampleTitles.length < 3) {
      const cardSelectors = [
        '[data-testid="resultItem"]',
        ".sr-resultList__item",
        ".sr-resultItemTile",
        "li.productOffers-listItem",
        ".offerList-item",
        "article",
      ].join(", ");
      const cards = Array.from(document.querySelectorAll(cardSelectors));

      for (const card of cards.slice(0, 40)) {
        const titleEl =
          card.querySelector(
            '[data-testid*="title"], .sr-productSummary__title, .productOffers-listItemTitle, h2, h3, a[title]'
          ) || null;
        const cardTitle =
          titleEl?.getAttribute("title") || titleEl?.textContent || "";
        if (cardTitle) addTitle(cardTitle);

        const priceNodes = card.querySelectorAll(
          '[data-testid*="price"], .sr-detailedPriceInfo__price, .productOffers-listItemOfferPrice, [class*="price"]'
        );
        let foundInCard = false;
        for (const pn of priceNodes) {
          const pText = (pn.textContent || "").trim();
          if (!pText || !pText.includes("€")) continue;
          const { price } = parsePrice(pText, "EUR");
          if (price >= 3) {
            addPrice(price);
            usedDom = true;
            foundInCard = true;
            break;
          }
        }

        if (!foundInCard) {
          const cardText = (card.textContent || "").replace(/\s+/g, " ");
          const euroMatches = cardText.match(/(?:ab\s*)?(?:€\s*)?\d{1,4}(?:[.,]\d{2})?\s*€/g);
          if (euroMatches && euroMatches.length > 0) {
            const { price } = parsePrice(euroMatches[0], "EUR");
            if (price >= 3) {
              addPrice(price);
              usedDom = true;
            }
          }
        }
      }

      // Final page-level fallback if still empty
      if (rawPrices.length === 0) {
        const mainText = (document.querySelector("main")?.innerText || document.body?.innerText || "").slice(0, 30000);
        const matches = mainText.match(/\d{1,4},\d{2}\s*€/g) || [];
        for (const m of matches.slice(0, 30)) {
          const { price } = parsePrice(m, "EUR");
          if (price >= 3) {
            addPrice(price);
            usedDom = true;
          }
        }
      }

      // Try to extract offer count badge on product detail page (e.g. "24 Angebote")
      if (offerCount === 0) {
        const bodyHead = (document.querySelector("main")?.innerText || "").slice(0, 4000);
        const offersMatch = bodyHead.match(/\b(\d{1,4})\s+Angebote\b/i);
        if (offersMatch) {
          offerCount = Number.parseInt(offersMatch[1], 10) || 0;
        }
      }
    }

    // Keyword detection from URL ?q=, search box, or H1
    const params = new URLSearchParams(window.location.search || "");
    const searchInputVal =
      document.querySelector('input[name="q"], input[type="search"], #i-search-input')?.value || "";
    const h1Text = (document.querySelector("h1")?.textContent || "").replace(/\s+/g, " ").trim();
    if (h1Text) addTitle(h1Text);
    const keyword = (params.get("q") || searchInputVal || h1Text || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);

    const sortedPrices = [...rawPrices].sort((a, b) => a - b);
    const medianPrice = computeMedian(sortedPrices);
    const avgPrice =
      sortedPrices.length > 0
        ? Math.round(
            (sortedPrices.reduce((sum, p) => sum + p, 0) / sortedPrices.length) * 100
          ) / 100
        : 0;
    const minPrice = sortedPrices.length > 0 ? sortedPrices[0] : 0;
    const maxPrice = sortedPrices.length > 0 ? sortedPrices[sortedPrices.length - 1] : 0;
    const finalOfferCount = Math.max(offerCount, sortedPrices.length);

    return {
      mode: "idealo",
      site: "DE",
      siteLabel: siteInfo.siteLabel,
      currency: "EUR",
      url: window.location.href,
      keyword,
      prices: sortedPrices,
      medianPrice,
      avgPrice,
      minPrice,
      maxPrice,
      offerCount: finalOfferCount,
      sampleTitles,
      sourceType: usedJsonLd && usedDom ? "json-ld+dom" : usedJsonLd ? "json-ld" : "dom",
      items: [],
    };
  }

  function extractCurrentPage() {
    const siteInfo = detectSite(window.location.hostname);
    if (!siteInfo) {
      return {
        mode: "unsupported",
        message: "当前页面不是亚马逊英/德站 (amazon.co.uk / amazon.de) 或德国比价网 (idealo.de)。",
        items: [],
      };
    }

    if (siteInfo.mode === "idealo") {
      return extractIdealoMode(siteInfo);
    }

    const path = window.location.pathname || "";
    const isDetail = /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(path);
    const isSearch =
      path === "/s" ||
      path.startsWith("/s/") ||
      Boolean(document.querySelector('div[data-component-type="s-search-result"][data-asin]'));

    if (isDetail) {
      return extractDetailMode(siteInfo);
    }
    if (isSearch) {
      return extractSearchMode(siteInfo);
    }

    return {
      mode: "other_amazon",
      site: siteInfo.site,
      siteLabel: siteInfo.siteLabel,
      message: "请先进入亚马逊搜索结果页 (/s) 或商品详情页 (/dp/) 再点击采集。",
      items: [],
    };
  }

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request && request.action === "EXTRACT_AMAZON_DATA") {
      try {
        const result = extractCurrentPage();
        sendResponse({ ok: true, data: result });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : "页面数据提取失败",
        });
      }
      return true;
    }
  });
})();
