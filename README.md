# PPC Desk

Production planning & control for a one-person PPC desk: sales plan → production plan (MPS) → line shifts & capacity → manpower → BOM explosion → MRP → supplier schedule → daily plan vs actual.

Built with Next.js 16 + Supabase. It replaces the workbooks in `reference/`; see [docs/ANALYSIS.md](docs/ANALYSIS.md) for what they do and the formula bugs fixed.

## Setup (about 10 minutes)

1. Create a free project at https://supabase.com.
2. In the Supabase dashboard, open **SQL Editor**, paste [`app/supabase/migrations/0001_init.sql`](app/supabase/migrations/0001_init.sql) and run it.
3. In **Project Settings → API**, copy the URL, the `anon` key and the `service_role` key into `app/.env.local` (template: `app/.env.local.example`).
4. Optional: in **Authentication → Providers → Email**, turn off "Confirm email" so the planner can sign in at once.
5. Run:

```powershell
cd app
npm install
npm run dev
```

6. Open http://localhost:3000, create the planner's account, then go to **Import Excel** and upload both workbooks (or run `npm run import-excel -- "..\reference\Production Quantity & Manpower Calculation for Dec-26 Rev00.xlsx" ..\reference\MY-22.xlsx`).

## Checks

```powershell
npm test          # planning engine against the workbook's own numbers
npm run build     # type check + production build
```

## Where things are

| Path | What |
|---|---|
| `app/src/lib/engine.ts` | All PPC calculations (netting, MPS, capacity, manpower, MRP, adherence), pure TypeScript |
| `app/src/lib/excel-import.ts` | Reads the existing Excel layout |
| `app/src/app/(app)/plans/[id]/*` | Plan tabs: overview, sales & production, capacity & manpower, MRP, suppliers, settings |
| `app/src/app/(app)/daily` | Daily production entry and adherence |
| `app/src/app/(app)/masters/*` | Lines, finished goods + BOM, child parts |
| `app/src/app/api/plans/[id]/export` | Excel download of a plan |
| `app/supabase/migrations` | Database schema with row-level security |

Deploy: push `app/` to GitHub and import it on Vercel with the two `NEXT_PUBLIC_SUPABASE_*` variables.
