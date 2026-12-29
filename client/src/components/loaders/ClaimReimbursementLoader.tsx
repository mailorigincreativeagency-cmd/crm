import { Skeleton } from "@/components/ui/skeleton";

export default function ClaimReimbursementLoader() {
  return (
    <div className="min-h-screen ">
      <div className="mx-auto w-full max-w-5xl">
        {/* =====================================================
            PAGE HEADER
        ====================================================== */}

        <div className="mb-6 flex items-center gap-3">
          <Skeleton className="h-11 w-11 rounded-xl" />

          <div className="space-y-2">
            <Skeleton className="h-6 w-52" />
            <Skeleton className="h-4 w-80 max-w-[80vw]" />
          </div>
        </div>

        {/* =====================================================
            MAIN FORM CARD
        ====================================================== */}

        <div className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          {/* Form Header */}
          <div className="border-b px-6 py-5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-4 rounded" />
              <Skeleton className="h-5 w-32" />
            </div>

            <Skeleton className="mt-2 h-4 w-72 max-w-full" />
          </div>

          <div className="space-y-8 p-6">
            {/* =================================================
                BASIC INFORMATION
            ================================================== */}

            <section className="space-y-5">
              {/* Expense Title */}
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-11 w-full rounded-md" />
              </div>

              {/* Type + Amount */}
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-11 w-full rounded-md" />
                  <Skeleton className="h-3 w-64 max-w-full" />
                </div>

                <div className="space-y-2">
                  <Skeleton className="h-4 w-32" />

                  <div className="flex">
                    <Skeleton className="h-11 w-[100px] rounded-r-none" />
                    <Skeleton className="h-11 flex-1 rounded-l-none" />
                  </div>

                  <Skeleton className="h-3 w-48 max-w-full" />
                </div>
              </div>

              {/* Expense Date */}
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full rounded-md" />
                <Skeleton className="h-3 w-64 max-w-full" />
              </div>

              {/* Description */}
              <div className="space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-[120px] w-full rounded-md" />

                <div className="flex justify-end">
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            </section>

            <div className="h-px bg-border" />

            {/* =================================================
                RECEIPT / PROOF
            ================================================== */}

            <section className="space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-5 w-32" />
                </div>

                <Skeleton className="mt-2 h-4 w-[420px] max-w-full" />
              </div>

              {/* Upload box */}
              <Skeleton className="h-[150px] w-full rounded-xl" />

              {/* File rows */}
              <div className="space-y-2">
                <Skeleton className="h-[70px] w-full rounded-xl" />
                <Skeleton className="h-[70px] w-full rounded-xl" />
              </div>
            </section>

            <div className="h-px bg-border" />

            {/* =================================================
                PAYMENT METHOD
            ================================================== */}

            <section className="space-y-5">
              <div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-4 rounded" />
                  <Skeleton className="h-5 w-44" />
                </div>

                <Skeleton className="mt-2 h-4 w-72 max-w-full" />
              </div>

              {/* Payment method cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[1, 2, 3].map((item) => (
                  <div key={item} className="rounded-xl border p-4">
                    <Skeleton className="h-9 w-9 rounded-lg" />
                    <Skeleton className="mt-4 h-4 w-24" />
                    <Skeleton className="mt-2 h-3 w-full" />
                    <Skeleton className="mt-1 h-3 w-4/5" />
                  </div>
                ))}
              </div>

              {/* Conditional payment details */}
              <div className="rounded-xl border bg-muted/50 p-4">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-2 h-11 w-full rounded-md" />
                <Skeleton className="mt-2 h-3 w-64 max-w-full" />
              </div>
            </section>

            <div className="h-px bg-border" />

            {/* =================================================
                ADDITIONAL NOTES
            ================================================== */}

            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-3 w-14" />
              </div>

              <Skeleton className="h-[100px] w-full rounded-md" />
            </section>
          </div>

          {/* ===================================================
              FOOTER
          ==================================================== */}

          <div className="flex flex-col-reverse gap-3 border-t bg-muted/40 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
            <Skeleton className="h-3 w-72 max-w-full" />

            <div className="flex justify-end gap-3">
              <Skeleton className="h-10 w-20 rounded-md" />
              <Skeleton className="h-10 w-32 rounded-md" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

