import { loadDemandData } from "@/lib/data";
import { UploadWizard } from "./UploadWizard";

export default async function UploadSchedule({ searchParams }: PageProps<"/requirements/upload">) {
  const d = await loadDemandData();
  const c = (await searchParams).c;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Upload customer schedule</h1>
        <p className="muted mt-1">Paste the mail (Gmail / Outlook / Word), or upload Excel, CSV, a screenshot or a PDF. Then confirm who sent it and where it is delivered.</p>
      </div>
      <UploadWizard data={d} hasAi={!!process.env.GEMINI_API_KEY} initialCustomer={typeof c === "string" ? c : ""} initialKind={(await searchParams).kind === "trial" ? "trial" : "schedule"} />
    </div>
  );
}
