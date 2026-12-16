import { OperationsWorkbenchClient } from "@/components/operations/OperationsWorkbenchClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function OperationsPage() {
  return <OperationsWorkbenchClient />;
}
