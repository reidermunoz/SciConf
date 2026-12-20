import { ChevronLeft, ChevronRight } from "lucide-react";

function getVisiblePages(currentPage, totalPages) {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    const pages = [1];
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);

    if (start > 2) {
        pages.push("ellipsis-start");
    }
    for (let p = start; p <= end; p += 1) {
        pages.push(p);
    }
    if (end < totalPages - 1) {
        pages.push("ellipsis-end");
    }
    pages.push(totalPages);
    return pages;
}

export default function Pagination({
    currentPage,
    totalItems,
    pageSize = 10,
    onPageChange,
    itemLabel = "elementos",
    totalUnfiltered = null,
}) {
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const safePage = Math.min(Math.max(1, currentPage), totalPages);
    const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
    const endIdx = Math.min(safePage * pageSize, totalItems);
    const pages = getVisiblePages(safePage, totalPages);

    return (
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm text-slate-500 sm:flex-row">
            <p className="text-xs sm:text-sm">
                {totalItems === 0 ? (
                    <>Mostrando 0 {itemLabel}</>
                ) : (
                    <>
                        Mostrando <span className="font-semibold text-slate-700">{startIdx}–{endIdx}</span> de{" "}
                        <span className="font-semibold text-slate-700">{totalItems}</span> {itemLabel}
                        {totalUnfiltered !== null && totalUnfiltered !== totalItems && (
                            <span className="text-slate-400"> (filtrados de {totalUnfiltered})</span>
                        )}
                    </>
                )}
            </p>

            {totalPages > 1 && (
                <nav aria-label={`Paginación de ${itemLabel}`} className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => onPageChange(safePage - 1)}
                        disabled={safePage <= 1}
                        aria-label="Página anterior"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Anterior</span>
                    </button>

                    <div className="flex items-center gap-1">
                        {pages.map((page) =>
                            typeof page === "string" ? (
                                <span
                                    key={page}
                                    className="inline-flex h-8 w-7 items-center justify-center text-xs text-slate-400 select-none"
                                >
                                    …
                                </span>
                            ) : (
                                <button
                                    key={page}
                                    type="button"
                                    onClick={() => onPageChange(page)}
                                    aria-current={page === safePage ? "page" : undefined}
                                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-semibold transition cursor-pointer ${
                                        page === safePage
                                            ? "border-brand-600 bg-brand-600 text-white shadow-2xs"
                                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                    }`}
                                >
                                    {page}
                                </button>
                            )
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => onPageChange(safePage + 1)}
                        disabled={safePage >= totalPages}
                        aria-label="Página siguiente"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                    >
                        <span className="hidden sm:inline">Siguiente</span>
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                    </button>
                </nav>
            )}
        </div>
    );
}
