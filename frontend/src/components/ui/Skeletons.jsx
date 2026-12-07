export function TableSkeleton({
    rows = 5,
    variant = "articles",
    showActions = true,
    asTable = false,
}) {
    const rowIndices = Array.from({ length: rows }, (_, i) => i);

    const renderRows = () =>
        rowIndices.map((idx) => {
            if (variant === "users") {
                return (
                    <tr key={idx} className="border-b border-slate-100 last:border-b-0">
                        {/* Usuario (Avatar + Nombre) */}
                        <td className="px-4 py-3.5">
                            <div className="flex items-center gap-3">
                                <div className="size-9 shrink-0 animate-pulse rounded-full bg-slate-200/70" />
                                <div className="space-y-1.5">
                                    <div className="h-3.5 w-28 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-2.5 w-36 animate-pulse rounded-md bg-slate-200/50" />
                                </div>
                            </div>
                        </td>
                        {/* Correo */}
                        <td className="px-4 py-3.5">
                            <div className="h-3.5 w-44 animate-pulse rounded-md bg-slate-200/70" />
                        </td>
                        {/* Teléfono */}
                        <td className="px-4 py-3.5">
                            <div className="h-3.5 w-24 animate-pulse rounded-md bg-slate-200/70" />
                        </td>
                        {/* Roles */}
                        <td className="px-4 py-3.5">
                            <div className="flex items-center gap-1.5">
                                <div className="h-6 w-28 animate-pulse rounded-full bg-slate-200/70" />
                            </div>
                        </td>
                        {/* Estado */}
                        <td className="px-4 py-3.5">
                            <div className="h-6 w-20 animate-pulse rounded-full bg-slate-200/70" />
                        </td>
                        {/* Acciones */}
                        {showActions && (
                            <td className="px-4 py-3.5 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                    <div className="size-7 animate-pulse rounded-lg bg-slate-200/70" />
                                    <div className="size-7 animate-pulse rounded-lg bg-slate-200/70" />
                                    <div className="size-7 animate-pulse rounded-lg bg-slate-200/70" />
                                </div>
                            </td>
                        )}
                    </tr>
                );
            }

            // Default: articles / versions table rows
            return (
                <tr key={idx} className="border-b border-slate-100 last:border-b-0">
                    {/* Título más ancho + resumen */}
                    <td className="px-6 py-4">
                        <div className="space-y-2">
                            <div className="h-4 w-56 animate-pulse rounded-md bg-slate-200/70 sm:w-72" />
                            <div className="h-3 w-40 animate-pulse rounded-md bg-slate-200/50 sm:w-52" />
                        </div>
                    </td>
                    {/* Línea Temática (badge en píldora) */}
                    <td className="px-6 py-4">
                        <div className="h-6 w-32 animate-pulse rounded-full bg-slate-200/70" />
                    </td>
                    {/* Autor */}
                    <td className="px-6 py-4">
                        <div className="space-y-1.5">
                            <div className="h-3.5 w-28 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="h-2.5 w-36 animate-pulse rounded-md bg-slate-200/50" />
                        </div>
                    </td>
                    {/* Estado (badge en píldora) */}
                    <td className="px-6 py-4">
                        <div className="h-6 w-24 animate-pulse rounded-full bg-slate-200/70" />
                    </td>
                    {/* Acciones a la derecha */}
                    {showActions && (
                        <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                                <div className="h-7 w-14 animate-pulse rounded-lg bg-slate-200/70" />
                                <div className="h-7 w-20 animate-pulse rounded-lg bg-slate-200/70" />
                            </div>
                        </td>
                    )}
                </tr>
            );
        });

    if (asTable) {
        return (
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-slate-600">
                        <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold uppercase tracking-wider text-slate-600">
                            <tr>
                                <th className="px-6 py-3.5">Artículo / Versión</th>
                                <th className="px-6 py-3.5">Línea Temática</th>
                                <th className="px-6 py-3.5">Autor / Responsable</th>
                                <th className="px-6 py-3.5">Estado</th>
                                <th className="px-6 py-3.5 text-right">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80">{renderRows()}</tbody>
                    </table>
                </div>
            </div>
        );
    }

    return <>{renderRows()}</>;
}

export function DashboardSkeleton({ isAuthor = false }) {
    const kpiIndices = isAuthor ? [0, 1, 2, 3] : [0, 1, 2, 3, 4];
    const chartIndices = [0, 1, 2, 3];

    return (
        <div className="flex flex-col gap-5">
            {/* Barra resumen de 4 fechas del cronograma */}
            <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-sm sm:grid-cols-2 xl:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                    <div
                        key={i}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-3 py-2.5"
                    >
                        <div className="space-y-1.5">
                            <div className="h-2.5 w-20 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="h-3.5 w-28 animate-pulse rounded-md bg-slate-200/70" />
                        </div>
                        <div className="h-5 w-16 animate-pulse rounded-full bg-slate-200/70" />
                    </div>
                ))}
            </div>

            {/* Fila de tarjetas KPI (4 para Autor, 5 para Admin / Comité) */}
            <div
                className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
                    isAuthor ? "lg:grid-cols-4" : "xl:grid-cols-5"
                }`}
            >
                {kpiIndices.map((i) => (
                    <div
                        key={i}
                        className="flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-slate-200 bg-white p-5 shadow-sm"
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="space-y-2.5">
                                <div className="h-3 w-24 animate-pulse rounded-md bg-slate-200/70" />
                                <div className="h-7 w-16 animate-pulse rounded-md bg-slate-200/70" />
                            </div>
                            <div className="size-10 shrink-0 animate-pulse rounded-xl bg-slate-200/70" />
                        </div>
                        <div className="mt-4 border-t border-slate-100 pt-2.5">
                            <div className="h-3 w-36 animate-pulse rounded-md bg-slate-200/60" />
                        </div>
                    </div>
                ))}
            </div>

            {/* Contenedores inferiores de gráficos y cronograma vigente */}
            {isAuthor ? (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                    <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-7">
                        <div className="mb-4 space-y-2">
                            <div className="h-4 w-44 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="h-3 w-72 max-w-full animate-pulse rounded-md bg-slate-200/50" />
                        </div>
                        <div className="flex h-72 items-end justify-around gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-6">
                            <div className="h-24 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                            <div className="h-44 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                            <div className="h-32 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                            <div className="h-52 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                            <div className="h-28 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                        </div>
                    </div>
                    <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-5">
                        <div className="mb-4 space-y-2">
                            <div className="h-4 w-52 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="h-3 w-64 max-w-full animate-pulse rounded-md bg-slate-200/50" />
                        </div>
                        <div className="flex flex-col gap-3">
                            {[0, 1, 2].map((i) => (
                                <div
                                    key={i}
                                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="h-4 w-44 animate-pulse rounded-md bg-slate-200/70" />
                                        <div className="h-5 w-20 animate-pulse rounded-full bg-slate-200/70" />
                                    </div>
                                    <div className="h-3 w-60 max-w-full animate-pulse rounded-md bg-slate-200/50" />
                                    <div className="h-3.5 w-36 animate-pulse rounded-md bg-slate-200/70" />
                                </div>
                            ))}
                            <div className="mt-1 space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                                <div className="flex items-center justify-between">
                                    <div className="h-3 w-36 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-5 w-24 animate-pulse rounded-full bg-slate-200/70" />
                                </div>
                                <div className="h-4 w-44 animate-pulse rounded-md bg-slate-200/70" />
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    {chartIndices.map((i) => (
                        <div
                            key={i}
                            className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm"
                        >
                            <div className="mb-4 space-y-2">
                                <div className="h-4 w-48 animate-pulse rounded-md bg-slate-200/70" />
                                <div className="h-3 w-72 max-w-full animate-pulse rounded-md bg-slate-200/50" />
                            </div>
                            <div className="flex h-64 items-end justify-around gap-3 rounded-xl border border-slate-100 bg-slate-50/50 p-6">
                                <div className="h-24 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                                <div className="h-40 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                                <div className="h-32 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                                <div className="h-48 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                                <div className="h-28 w-10 animate-pulse rounded-t-md bg-slate-200/70" />
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export function ProfileSkeleton() {
    return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 lg:items-start">
                {/* Columna Izquierda (1/3): Avatar y Roles */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-1">
                    <div className="flex flex-col items-center border-b border-slate-100 pb-6">
                        <div className="size-16 animate-pulse rounded-2xl bg-slate-200/70" />
                        <div className="mt-3.5 h-5 w-40 animate-pulse rounded-md bg-slate-200/70" />
                        <div className="mt-1.5 h-3 w-24 animate-pulse rounded-md bg-slate-200/60" />
                        <div className="mt-1.5 h-3 w-44 animate-pulse rounded-md bg-slate-200/50" />
                    </div>

                    <div className="border-b border-slate-100 py-5">
                        <div className="mb-3 flex items-center justify-between">
                            <div className="h-3 w-28 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="h-4 w-6 animate-pulse rounded-full bg-slate-200/70" />
                        </div>
                        <div className="space-y-2">
                            <div className="h-9 w-full animate-pulse rounded-xl bg-slate-200/70" />
                            <div className="h-9 w-full animate-pulse rounded-xl bg-slate-200/50" />
                        </div>
                    </div>

                    <div className="pt-5 space-y-3">
                        <div className="h-4 w-40 animate-pulse rounded-md bg-slate-200/70" />
                        <div className="h-3 w-56 animate-pulse rounded-md bg-slate-200/50" />
                        <div className="h-9 w-full animate-pulse rounded-lg bg-slate-200/70" />
                    </div>
                </div>

                {/* Columna Derecha (2/3): Campos del formulario */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 lg:col-span-2">
                    <div className="space-y-6">
                        <div>
                            <div className="mb-4 h-3.5 w-44 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <div className="h-3.5 w-32 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-11 w-full animate-pulse rounded-lg bg-slate-200/70" />
                                </div>
                                <div className="space-y-2">
                                    <div className="h-3.5 w-36 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-11 w-full animate-pulse rounded-lg bg-slate-200/70" />
                                </div>
                            </div>
                        </div>

                        <div className="border-t border-slate-100" />

                        <div>
                            <div className="mb-4 h-3.5 w-56 animate-pulse rounded-md bg-slate-200/70" />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                {[0, 1, 2, 3].map((i) => (
                                    <div key={i} className="space-y-2">
                                        <div className="h-3.5 w-28 animate-pulse rounded-md bg-slate-200/70" />
                                        <div className="h-11 w-full animate-pulse rounded-lg bg-slate-200/70" />
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="flex items-center justify-between border-t border-slate-100 pt-5">
                            <div className="h-3.5 w-40 animate-pulse rounded-md bg-slate-200/60" />
                            <div className="flex gap-3">
                                <div className="h-10 w-28 animate-pulse rounded-lg bg-slate-200/70" />
                                <div className="h-10 w-36 animate-pulse rounded-lg bg-slate-200/70" />
                            </div>
                        </div>
                    </div>
                </div>
        </div>
    );
}

export function AgendaSkeleton() {
    return (
        <div className="flex flex-col gap-6">
            {/* Fila de días y filtros */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-wrap gap-2">
                        {[0, 1, 2].map((d) => (
                            <div
                                key={d}
                                className="h-14 w-32 animate-pulse rounded-xl bg-slate-200/70"
                            />
                        ))}
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                        <div className="h-9 w-40 animate-pulse rounded-lg bg-slate-200/70" />
                        <div className="h-9 w-48 animate-pulse rounded-lg bg-slate-200/70" />
                    </div>
                </div>
            </div>

            {/* 2 columnas simulando salas con bloques de sesiones */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {[0, 1].map((roomIdx) => (
                    <div
                        key={roomIdx}
                        className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                    >
                        {/* Encabezado de sala */}
                        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3.5">
                            <div className="space-y-1.5">
                                <div className="h-4 w-36 animate-pulse rounded-md bg-slate-200/70" />
                                <div className="h-3 w-48 animate-pulse rounded-md bg-slate-200/60" />
                            </div>
                            <div className="h-7 w-24 animate-pulse rounded-lg bg-slate-200/70" />
                        </div>

                        {/* Sesiones simuladas */}
                        <div className="flex flex-col gap-3.5 p-4">
                            <div className="h-3 w-40 animate-pulse rounded-md bg-slate-200/60" />
                            <div className="space-y-3 rounded-xl border border-slate-200 p-3.5">
                                <div className="flex items-center justify-between">
                                    <div className="flex gap-2">
                                        <div className="h-5 w-24 animate-pulse rounded-md bg-slate-200/70" />
                                        <div className="h-5 w-32 animate-pulse rounded-full bg-slate-200/70" />
                                    </div>
                                    <div className="h-6 w-20 animate-pulse rounded-lg bg-slate-200/70" />
                                </div>
                                <div className="h-4 w-56 animate-pulse rounded-md bg-slate-200/70" />
                                <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5">
                                    <div className="h-4 w-28 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-3.5 w-64 max-w-full animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-3 w-40 animate-pulse rounded-md bg-slate-200/50" />
                                </div>
                            </div>

                            {/* Receso de almuerzo */}
                            <div className="h-10 w-full animate-pulse rounded-xl bg-slate-200/50" />

                            <div className="h-3 w-36 animate-pulse rounded-md bg-slate-200/60" />
                            <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5">
                                <div className="flex gap-2">
                                    <div className="h-5 w-24 animate-pulse rounded-md bg-slate-200/70" />
                                    <div className="h-5 w-28 animate-pulse rounded-full bg-slate-200/70" />
                                </div>
                                <div className="h-4 w-48 animate-pulse rounded-md bg-slate-200/70" />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
