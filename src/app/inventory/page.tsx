import Link from "next/link";
import { Ship, ArrowLeft } from "lucide-react";

export default function InventoryPlaceholderPage() {
  return (
    <div className="mx-auto max-w-[960px] px-6 py-14">
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-12 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] text-[#111827]">
          <Ship className="h-5 w-5" />
        </div>
        <div className="mt-4 inline-flex items-center rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium text-[#6B7280]">
          待开发
        </div>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#111827]">
          库存与头程
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-[#6B7280]">
          后续将在此建设国内中转仓、英国/德国 FBA 补货计划、海运/空派/铁路头程批次追踪与断货预警。
        </p>
        <Link
          href="/"
          className="mt-7 inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#374151] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          返回选品调研与立项
        </Link>
      </div>
    </div>
  );
}
