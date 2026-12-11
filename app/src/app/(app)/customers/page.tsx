import { loadDemandData } from "@/lib/data";
import { CustomersEditor } from "./CustomersEditor";

export default async function Customers({ searchParams }: PageProps<"/customers">) {
  const d = await loadDemandData();
  const sel = (await searchParams).c;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Customers &amp; locations</h1>
        <p className="muted mt-1">Who orders (gives the PO and pays), where we deliver (plant, sub-location, address), and which of their part numbers is which of our FGs.</p>
      </div>
      <CustomersEditor data={d} initial={typeof sel === "string" ? sel : undefined} />
    </div>
  );
}
