import { NextRequest, NextResponse } from "next/server";
import { invokeConfiguredAiJson } from "@/lib/ai-forecast";

export const dynamic = "force-dynamic";

interface BrandAccessoryIdea {
  id: string;
  zhName: string;
  ukKeyword: string;
  deKeyword: string;
  sourcing1688Keyword: string;
  compatibleModels: string;
  whyHighRepurchase: string;
  complianceAdvantage: string;
  ukPriceHint: string;
  dePriceHint: string;
  ukSuggestedPrice: number;
  deSuggestedPrice: number;
}

const BUILTIN_ACCESSORY_PACKS: Record<string, BrandAccessoryIdea[]> = {
  karcher: [
    {
      id: "kaercher-1",
      zhName: "凯驰 K2-K7 通用黄铜快接转接头 + O 型密封圈 10件套",
      ukKeyword: "karcher k2 k7 brass quick connect adapter o ring kit",
      deKeyword: "kärcher k2 k7 messing schnellkupplung dichtungsringe set",
      sourcing1688Keyword: "凯驰高压清洗机黄铜快接头 O型密封圈套装",
      compatibleModels: "Kärcher K2 / K3 / K4 / K5 / K7 全系高压清洗机",
      whyHighRepurchase: "原装塑料卡扣和橡胶密封圈极易老化漏水，属于高频易损替换件",
      complianceAdvantage: "纯黄铜+丁腈橡胶物理结构，无电无磁、免 WEEE/CE 电子认证",
      ukPriceHint: "£11.99 - £16.99",
      dePriceHint: "€12.99 - €18.99",
      ukSuggestedPrice: 13.99,
      deSuggestedPrice: 15.99,
    },
    {
      id: "kaercher-2",
      zhName: "凯驰窗擦 WV2/WV5 硅胶替换刮条 + 细纤维清洁布套装",
      ukKeyword: "karcher window vac wv2 wv5 replacement rubber blades cloths",
      deKeyword: "kärcher fenstersauger wv2 wv5 abziehlippen mikrofasertücher",
      sourcing1688Keyword: "凯驰擦窗机硅胶刮条替换装 超细纤维拖布",
      compatibleModels: "Kärcher WV2 / WV5 / WV6 (280mm 宽口)",
      whyHighRepurchase: "欧洲家庭高频擦窗与浴室除水汽，硅胶条 3–6 个月即磨损留水痕",
      complianceAdvantage: "纯硅胶+纤维布轻小件，可压入大号信封省 FBA 尾程费",
      ukPriceHint: "£12.99 - £17.99",
      dePriceHint: "€13.99 - €19.99",
      ukSuggestedPrice: 14.99,
      deSuggestedPrice: 16.99,
    },
    {
      id: "kaercher-3",
      zhName: "凯驰高压水枪加厚壁挂收纳架（免杂乱收纳喷杆/泡沫壶）",
      ukKeyword: "wall mount organizer holder for karcher pressure washer lance",
      deKeyword: "wandhalterung aufbewahrung für kärcher hochdruckreiniger zubehör",
      sourcing1688Keyword: "高压清洗机喷枪壁挂收纳架 碳钢配件架",
      compatibleModels: "Kärcher K2–K7 喷枪、旋转刷、雪泡壶通用",
      whyHighRepurchase: "英德车库/花园收纳刚需，原厂不配支架导致配件堆地易踩坏",
      complianceAdvantage: "纯碳钢喷塑结构件，无专利冲突风险（仅做通用孔位支架）",
      ukPriceHint: "£18.99 - £25.99",
      dePriceHint: "€21.99 - €28.99",
      ukSuggestedPrice: 21.99,
      deSuggestedPrice: 24.99,
    },
  ],
  bosch: [
    {
      id: "bosch-1",
      zhName: "博世 18V 锂电池与电钻通用壁挂收纳卡扣（6只装）",
      ukKeyword: "wall mount tool battery holder compatible with bosch 18v",
      deKeyword: "wandhalterung akkuhalter kompatibel mit bosch 18v werkzeug",
      sourcing1688Keyword: "博世18V电池壁挂支架 电动工具卡扣架",
      compatibleModels: "Bosch Professional 18V & Power for ALL 系列",
      whyHighRepurchase: "欧洲 DIY 玩家车库墙面整理刚需，常按 6–10 只批量复购",
      complianceAdvantage: "纯 ABS 注塑物理支架，不含电芯、零带电合规风险",
      ukPriceHint: "£13.99 - £19.99",
      dePriceHint: "€15.99 - €22.99",
      ukSuggestedPrice: 16.99,
      deSuggestedPrice: 18.99,
    },
    {
      id: "bosch-2",
      zhName: "博世偏心砂光机 125mm 替换植绒底盘 + 8孔防堵砂纸套装",
      ukKeyword: "125mm sanding backing pad hook loop for bosch sander",
      deKeyword: "125mm schleifteller klett ersatz für bosch exzenterschleifer",
      sourcing1688Keyword: "125mm偏心砂光机替换粘盘 植绒背绒底盘",
      compatibleModels: "Bosch GEX 125-1 AE / PEX 220 A / PEX 300 AE",
      whyHighRepurchase: "魔术贴底盘高温打磨极易脱钩失效，德国木工 DIY 高频刚需耗材",
      complianceAdvantage: "纯 PU+尼龙粘扣耗材，体积小重量轻，海运泡重比极佳",
      ukPriceHint: "£11.99 - £16.99",
      dePriceHint: "€12.99 - €17.99",
      ukSuggestedPrice: 13.99,
      deSuggestedPrice: 14.99,
    },
  ],
  dyson: [
    {
      id: "dyson-1",
      zhName: "戴森 V7-V15 吸尘器免打孔碳钢落地收纳底座（兼容多吸头）",
      ukKeyword: "freestanding floor stand holder compatible with dyson v8 v11 v15",
      deKeyword: "bodenständer halterung kompatibel mit dyson v8 v11 v15 zubehör",
      sourcing1688Keyword: "戴森吸尘器免打孔落地支架 碳钢收纳架",
      compatibleModels: "Dyson V7 / V8 / V10 / V11 / V12 / V15",
      whyHighRepurchase: "英德租房群体严格限制墙面打孔，原厂挂墙座无法安装，落地架刚需极大",
      complianceAdvantage: "纯铁艺组装支架，无电源线无电芯，规避全部电子电器认证",
      ukPriceHint: "£29.99 - £42.99",
      dePriceHint: "€34.99 - €46.99",
      ukSuggestedPrice: 34.99,
      deSuggestedPrice: 38.99,
    },
    {
      id: "dyson-2",
      zhName: "戴森 V10/V11/V15 加固替换开关扳机 + 螺丝刀维护套装",
      ukKeyword: "heavy duty replacement trigger switch kit for dyson v10 v11",
      deKeyword: "verstärkter ersatz schalter auslöser reparaturset für dyson v10 v11",
      sourcing1688Keyword: "戴森V10 V11加强版开关按键 替换扳机维修套",
      compatibleModels: "Dyson V10 / V11 极易断裂通病机型",
      whyHighRepurchase: "原装红色扳机结构薄弱是全网高发差评痛点，加厚肋条改款直击维修刚需",
      complianceAdvantage: "纯塑料机械按键 + 附赠梅花起子，超轻信封件，毛利率极高",
      ukPriceHint: "£9.99 - £13.99",
      dePriceHint: "€10.99 - €14.99",
      ukSuggestedPrice: 11.49,
      deSuggestedPrice: 12.99,
    },
  ],
  uk_radiator: [
    {
      id: "uk-rad-1",
      zhName: "英式暖气片实心黄铜放气钥匙 + 防滴水集水杯套装",
      ukKeyword: "solid brass radiator bleed key clock type drip catcher set",
      deKeyword: "heizung entlüftungsschlüssel messing vierkant set",
      sourcing1688Keyword: "英式暖气片黄铜放气钥匙 四方阀钥匙套装",
      compatibleModels: "英国老式铸铁/钢制暖气片标准 5mm 四方阀通用",
      whyHighRepurchase: "英国每年秋冬供暖前家家户户必放气，小钥匙极易丢失，组合防滴杯防比价",
      complianceAdvantage: "纯金属+硅胶结构，极轻小可走轻型/标准信封档，无认证门槛",
      ukPriceHint: "£8.99 - £12.99",
      dePriceHint: "€9.99 - €13.99",
      ukSuggestedPrice: 10.49,
      deSuggestedPrice: 11.99,
    },
    {
      id: "uk-rad-2",
      zhName: "英国传统木窗/UPVC 窗防风毛条密封升级套装 + 除胶刮板",
      ukKeyword: "upvc window draught excluder seal gasket strip scraper kit",
      deKeyword: "fensterdichtung gummi hohlkammerprofil montage set",
      sourcing1688Keyword: "EPDM门窗密封胶条 卡槽式防风条 除胶铲",
      compatibleModels: "英国双层 UPVC 推拉/平开窗与老式 Sash Window",
      whyHighRepurchase: "英国能源账单高企，老房窗缝漏风痛点常年稳居家居热搜",
      complianceAdvantage: "纯 EPDM 橡胶+塑料刮板，无电无磁、高复购长青品",
      ukPriceHint: "£12.99 - £18.99",
      dePriceHint: "€14.99 - €20.99",
      ukSuggestedPrice: 15.49,
      deSuggestedPrice: 16.99,
    },
  ],
  de_window: [
    {
      id: "de-win-1",
      zhName: "德式内开内倒窗（Dreh-Kipp）免打孔夹挂式遮光帘/百叶支架套装",
      ukKeyword: "no drill clamp brackets for tilt and turn window blinds",
      deKeyword: "klemmträger ohne bohren für plissee rollo dreh kipp fenster",
      sourcing1688Keyword: "德式内开内倒窗免打孔夹具 百叶窗窗框卡扣",
      compatibleModels: "德国标准 15–25mm 厚度塑料/铝合金内开内倒窗框",
      whyHighRepurchase: "德国租房比例超过 50% 且严禁在窗框钻孔，免打孔 Klemmträger 是万年常青刚需",
      complianceAdvantage: "纯不锈钢+防滑硅胶垫机械结构件，免电子认证、耐海运不易碎",
      ukPriceHint: "£13.99 - £18.99",
      dePriceHint: "€14.99 - €21.99",
      ukSuggestedPrice: 15.99,
      deSuggestedPrice: 17.99,
    },
    {
      id: "de-win-2",
      zhName: "德式内倒窗防风多档微通风限位器（防大风猛撞窗扇）",
      ukKeyword: "tilt and turn window restrictor wind stay adjuster",
      deKeyword: "fenster kippbegrenzer sturmsicherung ohne bohren lüftungsbegrenzer",
      sourcing1688Keyword: "德式内倒窗防风限位器 窗扇固定卡扣",
      compatibleModels: "德国全系 Dreh-Kipp 内倒窗（Stoßlüften 通风习惯必备）",
      whyHighRepurchase: "德国人每天固定开窗通风（Stoßlüften），窗扇易被风吹合或留缝过大耗暖气",
      complianceAdvantage: "纯物理卡扣结构，单套体积极小，海运与 FBA 成本极低",
      ukPriceHint: "£12.99 - £16.99",
      dePriceHint: "€13.99 - €18.99",
      ukSuggestedPrice: 14.49,
      deSuggestedPrice: 15.99,
    },
  ],
};

function matchBuiltInPack(seed: string): BrandAccessoryIdea[] {
  const s = seed.toLowerCase();
  if (/kärcher|karcher|凯驰|清洗机/.test(s)) return BUILTIN_ACCESSORY_PACKS.karcher;
  if (/bosch|博世|工具/.test(s)) return BUILTIN_ACCESSORY_PACKS.bosch;
  if (/dyson|戴森|吸尘/.test(s)) return BUILTIN_ACCESSORY_PACKS.dyson;
  if (/暖气|radiator|老式窗|uk/.test(s)) return BUILTIN_ACCESSORY_PACKS.uk_radiator;
  if (/内开内倒|dreh|kipp|德式|de/.test(s)) return BUILTIN_ACCESSORY_PACKS.de_window;
  return [
    ...BUILTIN_ACCESSORY_PACKS.karcher.slice(0, 1),
    ...BUILTIN_ACCESSORY_PACKS.dyson.slice(0, 1),
    ...BUILTIN_ACCESSORY_PACKS.de_window.slice(0, 1),
  ];
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      seed?: string;
      preset?: string;
      brand?: string;
      market?: string;
    };
    const seed = String(body?.seed || body?.preset || body?.brand || "").trim();
    const market = String(body?.market || "UK_DE").toUpperCase();

    if (!seed) {
      return NextResponse.json(
        { error: "请选择欧洲本土设备快捷标签或输入目标设备名称。" },
        { status: 400 }
      );
    }

    const prompt = `你是深耕亚马逊英国站（UK）与德国站（DE）的中欧海运合规选品专家。
目标欧洲本土高频设备/基建主题：「${seed}」（目标站点：${market}）。

请专门围绕该设备裂变 **4–6 个「纯物理结构、无电、无磁、非整机、高复购的易损替换配件或通用收纳支架」** 选品机会：
- 严格过滤掉整机、带电机、带锂电池、带充电插头、需高额 UKCA/CE 电子认证的产品；
- 聚焦密封圈、转接头、硅胶刮条、滤网、卡扣、壁挂支架、维修小件、防护套等低合规门槛易损耗材；
- 英文关键词必须符合英国 en-GB 习惯（带 compatible with / replacement for 规避商标侵权），德语关键词必须使用地道复合词（带 kompatibel mit / ersatz für）。

严格返回纯 JSON：
{
  "summary": "一句总结该设备配件赛道的切入逻辑与规避侵权要点（30-60字）",
  "items": [
    {
      "zhName": "具体中文配件品名（含件数/规格）",
      "ukKeyword": "地道英国买家搜索词（en-GB）",
      "deKeyword": "地道德国买家复合词（de-DE）",
      "sourcing1688Keyword": "1688 搜货源精准中文词",
      "compatibleModels": "适配的具体热门型号范围",
      "whyHighRepurchase": "为何属于高复购/高频易损件（20-45字）",
      "complianceAdvantage": "为何满足无电无磁低合规门槛及海运泡重优势（20-45字）",
      "ukPriceHint": "£12.99 - £18.99",
      "dePriceHint": "€14.99 - €20.99",
      "ukSuggestedPrice": 15.99,
      "deSuggestedPrice": 17.99
    }
  ]
}`;

    const aiRes = await invokeConfiguredAiJson<{
      summary?: string;
      items?: Array<Partial<BrandAccessoryIdea>>;
    }>(prompt, { timeoutMs: 38000, taskProfile: "fast" });

    if (aiRes.ok && Array.isArray(aiRes.data?.items) && aiRes.data.items.length > 0) {
      const items: BrandAccessoryIdea[] = aiRes.data.items
        .slice(0, 6)
        .filter((x) => Boolean(x?.zhName && (x?.ukKeyword || x?.deKeyword)))
        .map((x, idx) => ({
          id: `acc-ai-${Date.now()}-${idx}`,
          zhName: String(x.zhName || "").trim(),
          ukKeyword: String(x.ukKeyword || "").trim(),
          deKeyword: String(x.deKeyword || "").trim(),
          sourcing1688Keyword: String(x.sourcing1688Keyword || x.zhName || "").trim(),
          compatibleModels: String(x.compatibleModels || seed).trim(),
          whyHighRepurchase: String(x.whyHighRepurchase || "高频易损替换需求稳定").trim(),
          complianceAdvantage: String(
            x.complianceAdvantage || "纯物理结构、无电无磁、免电子电器认证"
          ).trim(),
          ukPriceHint: String(x.ukPriceHint || "£12.99 - £18.99").trim(),
          dePriceHint: String(x.dePriceHint || "€14.99 - €20.99").trim(),
          ukSuggestedPrice: Number(x.ukSuggestedPrice) > 3 ? Number(x.ukSuggestedPrice) : 14.99,
          deSuggestedPrice: Number(x.deSuggestedPrice) > 3 ? Number(x.deSuggestedPrice) : 16.99,
        }));

      if (items.length > 0) {
        return NextResponse.json({
          ok: true,
          mode: "ai_live",
          model: aiRes.model || "gemini-4-hydrogen",
          summary:
            String(aiRes.data.summary || "").trim() ||
            `已围绕「${seed}」裂变 ${items.length} 款纯物理无电无磁高复购替换配件（标题请务必标注 compatible with / kompatibel mit 规避商标侵权）。`,
          items,
        });
      }
    }

    // Smooth built-in fallback when AI quota is temporarily exhausted or unconfigured
    const fallbackItems = matchBuiltInPack(seed);
    return NextResponse.json({
      ok: true,
      mode: "builtin_fallback",
      model: "builtin-eu-accessories",
      notice: aiRes.error
        ? `AI 实时裂变暂不可用（${aiRes.error}），已切换展示「${seed}」内置英德高复购无电配件选品包。`
        : undefined,
      summary: `已展示「${seed}」精选无电无磁易损替换配件方案（规避整机高认证门槛，适合中欧海运常青复购）。`,
      items: fallbackItems,
    });
  } catch (error) {
    console.error("POST /api/keywords/brand-accessories error:", error);
    return NextResponse.json(
      { error: "裂变欧洲大牌配件失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
