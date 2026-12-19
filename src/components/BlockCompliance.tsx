"use client";

import {
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Zap,
  Utensils,
  Copyright,
} from "lucide-react";
import type { ResearchFormInput } from "@/lib/evaluation";

interface Props {
  form: ResearchFormInput;
  onChange: <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => void;
}

export function BlockCompliance({ form, onChange }: Props) {
  const allPassed = form.patentChecked && form.ukcaChecked && form.ceEprChecked;
  const hasBattery = Boolean(form.attrHasBattery);
  const foodOrChild = Boolean(form.attrFoodOrChild);
  const hasBrandOrDesign = Boolean(form.attrHasBrandOrDesign);

  const patentQuery = (form.ukKeyword || form.name || "").trim();

  const attributeSwitches: Array<{
    key: "attrHasBattery" | "attrFoodOrChild" | "attrHasBrandOrDesign";
    label: string;
    hint: string;
    checked: boolean;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: "attrHasBattery",
      label: "带电 / 含电池 / 无线蓝牙",
      hint: "含插电、锂电池、LED 充电或蓝牙/WiFi 模块",
      checked: hasBattery,
      icon: Zap,
    },
    {
      key: "attrFoodOrChild",
      label: "接触食物 / 皮肤化妆品 / 儿童玩具",
      hint: "厨具、水杯、护肤美妆或 14 岁以下儿童用品",
      checked: foodOrChild,
      icon: Utensils,
    },
    {
      key: "attrHasBrandOrDesign",
      label: "带品牌 Logo 或特殊外观设计",
      hint: "私模造型、结构专利或第三方品牌元素",
      checked: hasBrandOrDesign,
      icon: Copyright,
    },
  ];

  const checklistItems: Array<{
    key: "patentChecked" | "ukcaChecked" | "ceEprChecked";
    title: string;
    desc: string;
  }> = [
    {
      key: "patentChecked",
      title: "专利与商标侵权已排查",
      desc: "已完成外观专利与英欧商标交叉检索，确认无高风险侵权隐患。",
    },
    {
      key: "ukcaChecked",
      title: "英国站 UKCA 认证与英代标签确认",
      desc: hasBattery
        ? "带电品类必须核验 UKCA 符合性声明、英规 BS1363 插头/安全标签及英国负责人（英代）。"
        : "已确认英国市场准入标签、英国负责人（英代）及对应品类安全要求。",
    },
    {
      key: "ceEprChecked",
      title: "德国站 CE 认证 & 德国 EPR 包装法/WEEE 确认",
      desc: hasBattery
        ? "带电品类必须确认 CE 认证、德国 LUCID 包装法、德国 WEEE 电子回收注册及电池法（BattG）。"
        : "已确认德国 EPR 包装法（LUCID）申报、欧代 GPSR 标签及对应品类合规文件。",
    },
  ];

  return (
    <section
      id="section-block-d"
      className="scroll-mt-[176px] xl:scroll-mt-[132px] rounded-2xl border border-[#E5E7EB] bg-white p-6 sm:p-7 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-2 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[#111827]">
            区块 D · 英德智能合规自检向导
          </h2>
          <p className="mt-1 text-xs text-[#6B7280]">
            先勾选产品物理属性，系统将自动生成英德必办合规清单与新手风险提示；三项确认均需人工排查后手动勾选
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#6B7280]">
            英德合规硬红线
          </span>
          <span
            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              allPassed
                ? "border-emerald-200/80 bg-emerald-50/80 text-emerald-700"
                : "border-red-200/80 bg-red-50/80 text-red-700"
            }`}
          >
            {allPassed ? "合规初筛已全部通过" : "存在未确认项（立项红线）"}
          </span>
        </div>
      </div>

      {/* Step 1: Product Physical Attribute Quick-Screen Switches */}
      <div>
        <div className="mb-3 text-xs font-semibold text-[#111827]">
          1. 产品物理属性快筛（默认关闭，按实际产品开启）
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {attributeSwitches.map((sw) => {
            const Icon = sw.icon;
            return (
              <button
                key={sw.key}
                type="button"
                role="switch"
                aria-checked={sw.checked}
                onClick={() => onChange(sw.key, !sw.checked)}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  sw.checked
                    ? "border-[#111827] bg-[#F9FAFB]"
                    : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#4B5563]" />
                    <span>{sw.label}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">
                    {sw.hint}
                  </p>
                </div>

                {/* Apple-style toggle switch */}
                <span
                  className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    sw.checked ? "bg-[#111827]" : "bg-[#E5E7EB]"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      sw.checked ? "translate-x-4.5" : "translate-x-0.5"
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Dynamically Generated UK & DE Compliance Guide + Risk Warnings */}
      <div className="space-y-3">
        <div className="text-xs font-semibold text-[#111827]">
          2. 系统自动生成的英德合规清单与风险提示
        </div>

        {/* Baseline Mandatory Compliance (Always shown) */}
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
            <ShieldCheck className="h-4 w-4 text-[#4B5563]" />
            <span>基础必做项（英德站所有实体商品均需满足）</span>
          </div>
          <ul className="mt-2 space-y-1.5 text-xs text-[#4B5563] list-disc pl-5">
            <li>
              <strong className="text-[#111827]">德国 EPR 包装法 (LUCID)</strong>：只要销往德国且含商品外包装/邮寄纸箱，必须注册 LUCID 号并向亚马逊后台提交，否则德国站强制禁售。
            </li>
            <li>
              <strong className="text-[#111827]">亚马逊英德站合规标签与欧代/英代信息（GPSR）</strong>：外箱与彩盒需印制欧代/英代联系地址、批次号、产品安全警示语及可回收标识。
            </li>
          </ul>
        </div>

        {/* Dynamic High-Risk Alert: Battery / Electronics */}
        {hasBattery && (
          <div className="rounded-xl border border-red-200/80 bg-red-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-800">
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                <span>带电 / 无线品类高合规门槛预警</span>
              </div>
              <span className="rounded-full border border-red-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-red-700">
                认证周期长、成本较高，新手慎入
              </span>
            </div>
            <ul className="mt-2.5 space-y-1.5 text-xs text-red-900/90 list-disc pl-5">
              <li>
                <strong>CE 认证 &amp; UKCA 认证</strong>：需核验供应商是否持有真实 EMC / LVD（含蓝牙/WiFi 需 RED 指令）检测报告与 DoC 符合性声明。
              </li>
              <li>
                <strong>德国 WEEE 电子回收注册</strong>：电子电气设备在德国站销售的强制准入门槛，注册周期通常 4–10 周且按品牌/类目收费。
              </li>
              <li>
                <strong>德国电池法 (BattG)</strong>：含内置或随附电池必须完成 BattG 注册，且头程运输需工厂提供 UN38.3 及 MSDS 运输鉴定报告。
              </li>
            </ul>
          </div>
        )}

        {/* Dynamic Alert: Food Contact / Skin / Kids Toy */}
        {foodOrChild && (
          <div className="rounded-xl border border-amber-200/90 bg-amber-50/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
              <span>食品接触 / 皮肤接触 / 儿童玩具专项合规要求</span>
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-amber-900/90 list-disc pl-5">
              <li>
                <strong>食品接触类（水壶/厨具/硅胶）</strong>：必须具备 <strong>德国 LFGB</strong> 或欧盟 (EC) No 1935/2004 食品级检测报告（避免重金属/塑化剂析出下架）。
              </li>
              <li>
                <strong>儿童玩具类（14 岁以下）</strong>：必须提供 <strong>EN71 玩具安全指令</strong>（EN71-1/2/3）完整测试报告、CE/UKCA 标志及年龄警示标签。
              </li>
              <li>
                <strong>接触皮肤/化妆品类</strong>：需具备 EU/UK CPSR 化妆品安全评估报告及 CPNP / SCPN 备案。
              </li>
            </ul>
          </div>
        )}

        {/* Dynamic Alert: Brand / Design Patent */}
        {hasBrandOrDesign && (
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <Copyright className="h-4 w-4 text-amber-700 shrink-0" />
              <span>外观设计专利与商标侵权强化排查提示</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-900/85">
              检测到涉及品牌 Logo 或特殊外观造型：切勿直接使用 1688 公模爆款原图或未经授权的造型，务必使用下方免费专利与商标检索工具交叉比对英国（UKIPO）和欧盟（EUIPO）已授权外观设计，必要时通过微创新修改轮廓特征。
            </p>
          </div>
        )}
      </div>

      {/* Step 3: Mandatory Human Verification Checkboxes + Built-in Free Patent/Trademark Search Toolbar */}
      <div className="space-y-3">
        <div className="text-xs font-semibold text-[#111827]">
          3. 人工排查确认（必须全部人工核验勾选后方可立项）
        </div>

        {checklistItems.map((item) => {
          const checked = form[item.key];
          return (
            <div
              key={item.key}
              className={`rounded-xl border p-4 transition ${
                checked
                  ? "border-[#E5E7EB] bg-[#F9FAFB]"
                  : "border-red-200/70 bg-red-50/20"
              }`}
            >
              <label className="flex items-start gap-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onChange(item.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] accent-[#111827] cursor-pointer"
                />
                <div className="flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-[#111827] bg-[#111827] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        法定硬性 · STATUTORY
                      </span>
                      <span className="text-sm font-medium text-[#111827]">
                        {item.title}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        checked ? "text-emerald-700" : "text-red-600"
                      }`}
                    >
                      {checked ? "已确认通过" : "未确认"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#6B7280]">{item.desc}</p>
                </div>
              </label>

              {/* Built-in Free Patent / Trademark One-Click Search Toolbar right under Patent Check */}
              {item.key === "patentChecked" && (
                <div className="mt-3.5 ml-7.5 border-t border-[#E5E7EB] pt-3">
                  <div className="mb-2 text-[11px] font-medium text-[#6B7280]">
                    免费专利 / 商标一键排查工具栏
                    {patentQuery ? `（自动带入：${patentQuery}）` : "（填写英国站核心词后自动带入）"}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`https://patents.google.com/?q=${encodeURIComponent(
                        patentQuery || "product design"
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition"
                    >
                      <span>Google Patents 全球专利检索</span>
                      <ExternalLink className="h-3 w-3 opacity-70" />
                    </a>

                    <a
                      href="https://euipo.europa.eu/eSearch/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition"
                    >
                      <span>EUIPO 欧盟外观与商标库</span>
                      <ExternalLink className="h-3 w-3 opacity-70" />
                    </a>

                    <a
                      href="https://www.ipo.gov.uk/types/design/d-os/d-find.htm"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition"
                    >
                      <span>UKIPO 英国知识产权局</span>
                      <ExternalLink className="h-3 w-3 opacity-70" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
