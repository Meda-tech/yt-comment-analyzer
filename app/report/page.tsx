import type { Metadata } from "next";
import { ReportScreen } from "@/components/ReportScreen";

export const metadata: Metadata = {
  title: "Report | Comment Intelligence",
};

export default function ReportPage() {
  return <ReportScreen />;
}
