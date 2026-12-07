import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import Chart from "react-apexcharts";
import toast from "react-hot-toast";
import useAuth from "../hooks/useAuth";
import { getDashboardSummary } from "../api/dashboardApi";
import {
    DocumentIcon,
    ChartIcon,
    LayersIcon,
    UsersIcon,
    CalendarIcon,
} from "../components/layout/icons";
import { DashboardSkeleton } from "../components/ui/Skeletons";
import UserAvatar from "../components/ui/UserAvatar";
import Tooltip from "../components/ui/Tooltip";

const STATUS_COLORS = {
    POSTULADO: "#64748b",
    EN_REVISION: "#3b82f6",
    ACEPTADO: "#10b981",
    RECHAZADO: "#f43f5e",
    CORRECCION_ENTREGADA: "#f59e0b",
    CON_AVAL_PRESENTACION: "#6366f1",
    FINAL_ENTREGADO: "#8b5cf6",
    CON_AVAL_PUBLICACION: "#0d9488",
};

const SHORT_STATUS_LABELS = {
    POSTULADO: "Postulado",
    EN_REVISION: "En revisión",
    ACEPTADO: "Aceptado",
    RECHAZADO: "Rechazado",
    CORRECCION_ENTREGADA: ["Corrección", "entregada"],
    CON_AVAL_PRESENTACION: ["Aval", "presentación"],
    FINAL_ENTREGADO: ["Versión", "final"],
    CON_AVAL_PUBLICACION: ["Aval", "publicación"],
};

const FULL_STATUS_LABELS = {
    POSTULADO: "Postulado",
    EN_REVISION: "En revisión",
    ACEPTADO: "Aceptado",
    RECHAZADO: "Rechazado",
    CORRECCION_ENTREGADA: "Corrección entregada",
    CON_AVAL_PRESENTACION: "Con aval para presentación",
    FINAL_ENTREGADO: "Versión final entregada",
    CON_AVAL_PUBLICACION: "Con aval para publicación",
};

const THEME_PALETTE = [
    "#465fff",
    "#0ea5e9",
    "#10b981",
    "#8b5cf6",
    "#f59e0b",
    "#ec4899",
];

function EmptyChartState({ icon = "📊", title, description }) {
    return (
        <div className="flex min-h-[260px] w-full flex-col items-center justify-center rounded-xl border border-dashed border-gray-200 bg-gray-50/60 p-6 text-center">
            <span className="mb-2 text-3xl" aria-hidden="true">
                {icon}
            </span>
            <p className="text-sm font-semibold text-gray-700">{title}</p>
            {description && (
                <p className="mt-1 max-w-sm text-xs text-gray-500">{description}</p>
            )}
        </div>
    );
}

function KpiCard({
    title,
    value,
    subtitle,
    icon: IconComponent,
    accentClass = "bg-brand-50 text-brand-500",
    to,
}) {
    const content = (
        <>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 transition-colors group-hover:text-brand-600">
                        {title}
                    </p>
                    <p className="mt-2 text-2xl font-bold text-gray-900">{value}</p>
                </div>
                {IconComponent && (
                    <div
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${accentClass}`}
                    >
                        <IconComponent className="size-5" />
                    </div>
                )}
            </div>
            {subtitle && (
                <p className="mt-3 border-t border-gray-100 pt-2.5 text-xs text-gray-500">
                    {subtitle}
                </p>
            )}
        </>
    );

    if (to) {
        return (
            <Link
                to={to}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-blue-500/80 bg-white p-5 shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:border-blue-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            >
                {content}
            </Link>
        );
    }

    return (
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-blue-500/80 bg-white p-5 shadow-sm">
            {content}
        </div>
    );
}

function getDeadlineStatus(isoDateStr) {
    if (!isoDateStr) {
        return {
            label: "Sin configurar",
            badgeCls: "bg-gray-100 text-gray-600 border-gray-200",
            dotCls: "bg-gray-400",
        };
    }
    const target = new Date(isoDateStr);
    if (Number.isNaN(target.getTime())) {
        return {
            label: "Sin configurar",
            badgeCls: "bg-gray-100 text-gray-600 border-gray-200",
            dotCls: "bg-gray-400",
        };
    }
    const now = new Date();
    const diffMs = target.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffMs < 0) {
        return {
            label: "Cerrado",
            badgeCls: "bg-rose-50 text-rose-700 border-rose-200",
            dotCls: "bg-rose-500",
        };
    }
    if (diffDays <= 3) {
        return {
            label: diffDays <= 1 ? "Vence < 24h" : `En ${diffDays} días`,
            badgeCls: "bg-amber-50 text-amber-800 border-amber-200",
            dotCls: "bg-amber-500",
        };
    }
    return {
        label: `Vigente (${diffDays}d)`,
        badgeCls: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dotCls: "bg-emerald-500",
    };
}

function formatDateTime(isoStr) {
    if (!isoStr) return "Pendiente de definir";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "Pendiente de definir";
    return d.toLocaleString("es-CO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatShortDateTime(isoStr) {
    if (!isoStr) return "Sin definir";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "Sin definir";
    return d.toLocaleString("es-CO", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatDateOnly(dateStr) {
    if (!dateStr) return null;
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("es-CO", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
}

function formatShortDateOnly(dateStr) {
    if (!dateStr) return null;
    const d = new Date(`${dateStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("es-CO", {
        day: "2-digit",
        month: "short",
    });
}

function DeadlinesCompactStrip({ deadlines }) {
    const items = [
        {
            key: "submissions",
            label: "Postulación",
            value: formatShortDateTime(deadlines?.submissions_deadline),
            fullValue: deadlines?.submissions_deadline
                ? formatDateTime(deadlines.submissions_deadline)
                : "Fecha límite de postulación sin definir",
            status: getDeadlineStatus(deadlines?.submissions_deadline),
        },
        {
            key: "corrections",
            label: "Correcciones",
            value: formatShortDateTime(deadlines?.corrections_deadline),
            fullValue: deadlines?.corrections_deadline
                ? formatDateTime(deadlines.corrections_deadline)
                : "Fecha límite de correcciones sin definir",
            status: getDeadlineStatus(deadlines?.corrections_deadline),
        },
        {
            key: "final",
            label: "Versión Final",
            value: formatShortDateTime(deadlines?.final_deadline),
            fullValue: deadlines?.final_deadline
                ? formatDateTime(deadlines.final_deadline)
                : "Fecha límite de versión final sin definir",
            status: getDeadlineStatus(deadlines?.final_deadline),
        },
    ];

    const hasEventDates = Boolean(
        deadlines?.conference_start_date && deadlines?.conference_end_date
    );
    const eventDatesText = hasEventDates
        ? `${formatShortDateOnly(deadlines.conference_start_date)} — ${formatDateOnly(deadlines.conference_end_date)}`
        : "Por confirmar";
    const fullEventDatesText = hasEventDates
        ? `${formatDateOnly(deadlines.conference_start_date)} — ${formatDateOnly(deadlines.conference_end_date)}`
        : "Fechas del evento por confirmar";
    const isAgendaPublished = deadlines?.agenda_status === "PUBLICADA";

    return (
        <section
            aria-label="Fechas límite vigentes de la conferencia"
            className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-sm sm:grid-cols-2 xl:grid-cols-4"
        >
            {items.map((item, idx) => (
                <Tooltip
                    key={item.key}
                    text={item.fullValue}
                    position="bottom"
                    align={idx === 0 ? "left" : "center"}
                    className="relative flex min-w-0 items-stretch"
                >
                    <div className="flex w-full items-center justify-between gap-2 rounded-xl bg-gray-50/80 px-3 py-2">
                        <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                                {item.label}
                            </p>
                            <p className="truncate text-xs font-bold text-gray-800">
                                {item.value}
                            </p>
                        </div>
                        <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${item.status.badgeCls}`}
                        >
                            <span className={`size-1.5 rounded-full ${item.status.dotCls}`} />
                            {item.status.label}
                        </span>
                    </div>
                </Tooltip>
            ))}

            <Tooltip
                text={fullEventDatesText}
                position="bottom"
                align="right"
                className="relative flex min-w-0 items-stretch"
            >
                <div className="flex w-full items-center justify-between gap-2 rounded-xl bg-brand-50/60 px-3 py-2">
                    <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                            Fechas del Evento
                        </p>
                        <p className="truncate text-xs font-bold text-gray-900">
                            {eventDatesText}
                        </p>
                    </div>
                    <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            isAgendaPublished
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : "border-amber-300 bg-amber-50 text-amber-800"
                        }`}
                    >
                        {isAgendaPublished ? "Agenda publicada" : "Agenda borrador"}
                    </span>
                </div>
            </Tooltip>
        </section>
    );
}

export default function Home() {
    const { user, activeRole, roleName, isAdmin, isCommittee } = useAuth();
    const displayName = user?.first_name
        ? `${user.first_name} ${user.last_name || ""}`.trim()
        : user?.username || "Usuario";
    const [summaryState, setSummaryState] = useState({ data: null, role: null });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [agendaGrouping, setAgendaGrouping] = useState("room_and_day"); // 'room_and_day' | 'room' | 'day'

    const fetchSummary = useCallback(
        async (isManual = false) => {
            if (isManual) {
                setLoading(true);
                setError("");
            }
            try {
                const res = await getDashboardSummary(activeRole);
                setSummaryState({ data: res.data, role: activeRole });
                setError("");
                if (isManual) {
                    toast.success("Indicadores actualizados");
                }
            } catch {
                setError("No se pudieron cargar las métricas del dashboard.");
                if (isManual) {
                    toast.error("Error al actualizar el dashboard.");
                }
            } finally {
                setLoading(false);
            }
        },
        [activeRole]
    );

    useEffect(() => {
        let ignore = false;
        setLoading(true);
        setError("");
        setSummaryState({ data: null, role: null });
        getDashboardSummary(activeRole)
            .then((res) => {
                if (!ignore) {
                    setSummaryState({ data: res.data, role: activeRole });
                    setError("");
                }
            })
            .catch(() => {
                if (!ignore) {
                    setSummaryState({ data: null, role: activeRole });
                    setError("No se pudieron cargar las métricas del dashboard.");
                }
            })
            .finally(() => {
                if (!ignore) {
                    setLoading(false);
                }
            });
        return () => {
            ignore = true;
        };
    }, [activeRole]);

    const isWaitingForRole =
        summaryState.data !== null && summaryState.role !== activeRole && !error;
    const isFetching = loading || isWaitingForRole;
    const summary = isWaitingForRole ? null : summaryState.data;

    const isCommitteeOrAdminView = summary
        ? summary.role_view === "ADMIN_COMMITTEE"
        : isAdmin || isCommittee;

    const kpis = summary?.kpis || {};
    const charts = summary?.charts || {};
    const deadlines = summary?.deadlines || {};

    // =========================================================================
    // CONFIGURACIÓN DE GRÁFICOS (APEXCHARTS)
    // =========================================================================

    // 1. Gráfico de Artículos por Estado (etiquetas cortas en eje X y completas en tooltip)
    const statusList = useMemo(
        () => charts.articles_by_status || [],
        [charts.articles_by_status]
    );
    const totalStatusArticles = useMemo(
        () => statusList.reduce((acc, item) => acc + (item.count || 0), 0),
        [statusList]
    );

    const statusChartConfig = useMemo(() => {
        const shortCategories = statusList.map(
            (item) => SHORT_STATUS_LABELS[item.status] || item.label
        );
        const fullCategories = statusList.map(
            (item) => FULL_STATUS_LABELS[item.status] || item.label
        );
        const dataValues = statusList.map((item) => item.count || 0);
        const colors = statusList.map(
            (item) => STATUS_COLORS[item.status] || "#465fff"
        );

        return {
            series: [
                {
                    name: "Artículos",
                    data: dataValues,
                },
            ],
            options: {
                chart: {
                    type: "bar",
                    toolbar: { show: false },
                    fontFamily: "inherit",
                },
                colors,
                plotOptions: {
                    bar: {
                        borderRadius: 6,
                        columnWidth: "48%",
                        distributed: true,
                    },
                },
                dataLabels: {
                    enabled: true,
                    formatter: (val) => (val > 0 ? val : ""),
                    style: {
                        fontSize: "12px",
                        colors: ["#1e293b"],
                    },
                },
                legend: { show: false },
                xaxis: {
                    categories: shortCategories,
                    labels: {
                        rotate: 0,
                        rotateAlways: false,
                        hideOverlappingLabels: false,
                        trim: false,
                        style: { fontSize: "11px", colors: "#475569" },
                    },
                },
                yaxis: {
                    min: 0,
                    forceNiceScale: true,
                    decimalsInFloat: 0,
                    labels: {
                        formatter: (val) => Math.round(val),
                        style: { fontSize: "11px", colors: "#64748b" },
                    },
                },
                grid: {
                    borderColor: "#f1f5f9",
                    strokeDashArray: 4,
                },
                tooltip: {
                    x: {
                        formatter: (val, { dataPointIndex }) =>
                            fullCategories[dataPointIndex] || val,
                    },
                    y: {
                        formatter: (val) => `${val} artículo(s)`,
                    },
                },
            },
        };
    }, [statusList]);

    // 2. Gráfico de Artículos por Línea Temática (Admin / Comité)
    const thematicList = useMemo(
        () => charts.articles_by_thematic_line || [],
        [charts.articles_by_thematic_line]
    );
    const totalThematicArticles = useMemo(
        () => thematicList.reduce((acc, item) => acc + (item.count || 0), 0),
        [thematicList]
    );

    const thematicChartConfig = useMemo(() => {
        const labels = thematicList.map((item) => item.label);
        const series = thematicList.map((item) => item.count || 0);

        return {
            series,
            options: {
                chart: {
                    type: "donut",
                    fontFamily: "inherit",
                },
                labels,
                colors: THEME_PALETTE,
                legend: {
                    position: "bottom",
                    fontSize: "12px",
                },
                dataLabels: {
                    enabled: true,
                    formatter: (val, opts) => {
                        const raw = opts.w.globals.series[opts.seriesIndex];
                        return raw > 0 ? `${raw}` : "";
                    },
                },
                plotOptions: {
                    pie: {
                        donut: {
                            size: "68%",
                            labels: {
                                show: true,
                                name: {
                                    show: true,
                                    fontSize: "12px",
                                    fontWeight: 500,
                                    color: "#64748b",
                                    offsetY: -6,
                                    formatter: () => "Total",
                                },
                                value: {
                                    show: true,
                                    fontSize: "22px",
                                    fontWeight: 600,
                                    color: "#334155",
                                    offsetY: 4,
                                    formatter: () => `${totalThematicArticles}`,
                                },
                                total: {
                                    show: true,
                                    showAlways: true,
                                    label: "Total",
                                    fontSize: "12px",
                                    fontWeight: 500,
                                    color: "#64748b",
                                    formatter: () => `${totalThematicArticles}`,
                                },
                            },
                        },
                    },
                },
                tooltip: {
                    y: {
                        formatter: (val) => `${val} artículo(s)`,
                    },
                },
            },
        };
    }, [thematicList, totalThematicArticles]);

    // 3. Gráfico de Carga de Evaluaciones por Miembro del Comité (asignados sobre máx. 3 vs evaluados)
    const workloadList = useMemo(() => {
        const rawList = charts.committee_workload || [];
        const countsByName = {};
        rawList.forEach((m) => {
            const base = (m.full_name || m.name || m.username || "").trim().toLowerCase();
            countsByName[base] = (countsByName[base] || 0) + 1;
        });
        return rawList.map((m) => {
            const baseName = (m.full_name || m.name || m.username || "").trim();
            const isDuplicate = countsByName[baseName.toLowerCase()] > 1;
            const alreadyTagged = baseName.includes(`(@${m.username})`);
            const displayLabel =
                isDuplicate && m.username && !alreadyTagged
                    ? `${baseName} (@${m.username})`
                    : m.name || baseName;
            return {
                ...m,
                displayLabel,
            };
        });
    }, [charts.committee_workload]);

    const workloadChartConfig = useMemo(() => {
        const categories = workloadList.map((m) => m.displayLabel);
        const assignedData = workloadList.map((m) => m.assigned || 0);
        const evaluatedData = workloadList.map((m) => m.completed || 0);

        return {
            series: [
                {
                    name: "Asignados (máx. 3)",
                    data: assignedData,
                },
                {
                    name: "Evaluados",
                    data: evaluatedData,
                },
            ],
            options: {
                chart: {
                    type: "bar",
                    toolbar: { show: false },
                    fontFamily: "inherit",
                },
                colors: ["#465fff", "#10b981"],
                plotOptions: {
                    bar: {
                        horizontal: true,
                        borderRadius: 4,
                        barHeight: "60%",
                        dataLabels: { position: "top" },
                    },
                },
                dataLabels: {
                    enabled: true,
                    offsetX: -6,
                    style: { fontSize: "11px", colors: ["#fff"] },
                    formatter: (val) => (val > 0 ? val : ""),
                },
                stroke: {
                    show: true,
                    width: 1,
                    colors: ["#fff"],
                },
                xaxis: {
                    categories,
                    min: 0,
                    max: 3,
                    tickAmount: 3,
                    stepSize: 1,
                    title: {
                        text: "Artículos (Límite máximo: 3 por jurado)",
                        style: { fontSize: "11px", color: "#64748b", fontWeight: 500 },
                    },
                    labels: {
                        formatter: (val) => Math.round(Number(val)),
                        style: { fontSize: "11px", colors: "#64748b" },
                    },
                },
                yaxis: {
                    min: 0,
                    max: 3,
                    labels: {
                        style: { fontSize: "12px", colors: "#334155" },
                    },
                },
                legend: {
                    position: "top",
                    horizontalAlign: "right",
                    fontSize: "12px",
                },
                grid: {
                    borderColor: "#f1f5f9",
                    strokeDashArray: 4,
                },
                tooltip: {
                    y: {
                        formatter: (val, { seriesIndex }) =>
                            seriesIndex === 0
                                ? `${val} / 3 asignados`
                                : `${val} evaluados`,
                    },
                },
            },
        };
    }, [workloadList]);

    // 4. Gráfico de Ponencias Programadas en la Agenda (por sala y/o por día)
    const agendaData = useMemo(
        () =>
            charts.agenda_presentations || {
                agenda_status: "BORRADOR",
                total_scheduled: 0,
                by_room: [],
                by_day: [],
                by_room_and_day: [],
            },
        [charts.agenda_presentations]
    );

    const agendaChartConfig = useMemo(() => {
        const byRoom = agendaData.by_room || [];
        const byDay = agendaData.by_day || [];
        const byRoomAndDay = agendaData.by_room_and_day || [];

        if (agendaGrouping === "room") {
            return {
                series: [
                    {
                        name: "Ponencias programadas",
                        data: byRoom.map((r) => r.count || 0),
                    },
                ],
                options: {
                    chart: { type: "bar", toolbar: { show: false }, fontFamily: "inherit" },
                    colors: ["#465fff"],
                    plotOptions: { bar: { borderRadius: 6, columnWidth: "45%" } },
                    dataLabels: { enabled: true },
                    xaxis: {
                        categories: byRoom.map((r) => r.room),
                        labels: { style: { fontSize: "11px", colors: "#475569" } },
                    },
                    yaxis: {
                        min: 0,
                        forceNiceScale: true,
                        decimalsInFloat: 0,
                        labels: { formatter: (v) => Math.round(v) },
                    },
                    grid: { borderColor: "#f1f5f9", strokeDashArray: 4 },
                    tooltip: { y: { formatter: (v) => `${v} ponencia(s)` } },
                },
            };
        }

        if (agendaGrouping === "day") {
            return {
                series: [
                    {
                        name: "Ponencias programadas",
                        data: byDay.map((d) => d.count || 0),
                    },
                ],
                options: {
                    chart: { type: "bar", toolbar: { show: false }, fontFamily: "inherit" },
                    colors: ["#0d9488"],
                    plotOptions: { bar: { borderRadius: 6, columnWidth: "45%" } },
                    dataLabels: { enabled: true },
                    xaxis: {
                        categories: byDay.map((d) => formatDateOnly(d.date) || d.date),
                        labels: { style: { fontSize: "11px", colors: "#475569" } },
                    },
                    yaxis: {
                        min: 0,
                        forceNiceScale: true,
                        decimalsInFloat: 0,
                        labels: { formatter: (v) => Math.round(v) },
                    },
                    grid: { borderColor: "#f1f5f9", strokeDashArray: 4 },
                    tooltip: { y: { formatter: (v) => `${v} ponencia(s)` } },
                },
            };
        }

        // Vista combinada: Por Día apilado/agrupado por Sala
        const dayCategories = byDay.map((d) => formatDateOnly(d.date) || d.date);
        const series = byRoomAndDay.map((roomObj) => ({
            name: roomObj.room,
            data: (roomObj.days || []).map((d) => d.count || 0),
        }));

        return {
            series,
            options: {
                chart: {
                    type: "bar",
                    stacked: true,
                    toolbar: { show: false },
                    fontFamily: "inherit",
                },
                colors: THEME_PALETTE,
                plotOptions: {
                    bar: {
                        borderRadius: 4,
                        columnWidth: "50%",
                    },
                },
                dataLabels: {
                    enabled: true,
                    formatter: (val) => (val > 0 ? val : ""),
                },
                xaxis: {
                    categories: dayCategories,
                    labels: { style: { fontSize: "11px", colors: "#475569" } },
                },
                yaxis: {
                    min: 0,
                    forceNiceScale: true,
                    decimalsInFloat: 0,
                    labels: { formatter: (v) => Math.round(v) },
                },
                legend: {
                    position: "top",
                    horizontalAlign: "right",
                    fontSize: "12px",
                },
                grid: { borderColor: "#f1f5f9", strokeDashArray: 4 },
                tooltip: {
                    y: { formatter: (v) => `${v} ponencia(s)` },
                },
            },
        };
    }, [agendaData, agendaGrouping]);

    const deadlineRows = [
        {
            key: "submissions",
            title: "Cierre de postulación inicial",
            description: "Envío y edición de propuestas iniciales en PDF.",
            dateValue: deadlines.submissions_deadline,
            status: getDeadlineStatus(deadlines.submissions_deadline),
        },
        {
            key: "corrections",
            title: "Límite de entrega de correcciones",
            description: "Subida de versión corregida para artículos aceptados.",
            dateValue: deadlines.corrections_deadline,
            status: getDeadlineStatus(deadlines.corrections_deadline),
        },
        {
            key: "final",
            title: "Límite de versión final y copyright",
            description: "Entrega de PDF definitivo y cesión de derechos firmada.",
            dateValue: deadlines.final_deadline,
            status: getDeadlineStatus(deadlines.final_deadline),
        },
    ];

    const hasConferenceRange = Boolean(
        deadlines.conference_start_date && deadlines.conference_end_date
    );

    return (
        <div className="flex flex-col gap-5 transition-opacity duration-200">
            {/* Encabezado siempre visible desde el primer instante */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3.5">
                    <Tooltip text="Ir a Mi Perfil" position="bottom" align="left">
                        <Link
                            to="/profile"
                            className="shrink-0 rounded-full ring-2 ring-blue-100 transition hover:opacity-90"
                        >
                            <UserAvatar
                                user={user}
                                name={displayName}
                                size="lg"
                                variant="gradient"
                            />
                        </Link>
                    </Tooltip>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="text-2xl font-bold text-gray-800">
                                Hola, {displayName}
                            </h2>
                            <span className="inline-flex items-center rounded-full border border-brand-200 bg-brand-50 px-3 py-0.5 text-xs font-semibold text-brand-700">
                                {roleName ||
                                    (isCommitteeOrAdminView
                                        ? "Comité Científico / Administrador"
                                        : "Autor")}
                            </span>
                        </div>
                        <p className="mt-1 truncate text-sm text-gray-500">
                            {isCommitteeOrAdminView
                                ? "Gestión general de postulaciones, evaluaciones del comité, avales y programación de la conferencia."
                                : "Seguimiento del estado de tus envíos, evaluaciones recibidas y fechas límite de la conferencia."}
                        </p>
                    </div>
                </div>

                <Tooltip text="Actualizar métricas desde la base de datos" position="bottom" align="right">
                    <button
                        type="button"
                        onClick={() => fetchSummary(true)}
                        disabled={isFetching}
                        className="flex items-center gap-2 self-start rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-700 shadow-xs transition hover:bg-gray-50 hover:text-brand-600 disabled:opacity-60"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className={`size-4 ${isFetching ? "animate-spin text-brand-600" : ""}`}
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                            />
                        </svg>
                        <span>Actualizar</span>
                    </button>
                </Tooltip>
            </div>

            {isFetching ? (
                <DashboardSkeleton isAuthor={!isCommitteeOrAdminView} />
            ) : error && !summary ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
                    <p className="text-sm font-semibold text-rose-700">{error}</p>
                    <button
                        type="button"
                        onClick={() => fetchSummary(true)}
                        className="mt-4 rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600"
                    >
                        Reintentar
                    </button>
                </div>
            ) : isCommitteeOrAdminView ? (
                <>
                    {/* Tira compacta horizontal con las fechas límite vigentes */}
                    <DeadlinesCompactStrip deadlines={deadlines} />

                    {/* Fila superior con los 5 KPIs clicables */}
                    <section
                        aria-label="Indicadores principales"
                        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
                    >
                        <KpiCard
                            title="Artículos Postulados"
                            value={kpis.total_articles ?? 0}
                            subtitle="Total activos en la conferencia"
                            icon={DocumentIcon}
                            accentClass="bg-brand-50 text-brand-500"
                            to="/articles"
                        />
                        <KpiCard
                            title="Tasa de Aceptación"
                            value={`${kpis.acceptance_rate ?? 0}%`}
                            subtitle={
                                (kpis.evaluated_articles ?? 0) > 0
                                    ? `${kpis.accepted_articles ?? 0} aceptados de ${kpis.evaluated_articles} evaluados`
                                    : "Sin artículos con dictamen aún"
                            }
                            icon={ChartIcon}
                            accentClass="bg-emerald-50 text-emerald-600"
                            to="/articles"
                        />
                        <KpiCard
                            title="Avance de Revisiones"
                            value={`${kpis.completed_reviews ?? 0} / ${kpis.assigned_reviews ?? 0}`}
                            subtitle={`${kpis.reviews_completion_rate ?? 0}% completado · ${kpis.pending_reviews ?? 0} pendientes`}
                            icon={LayersIcon}
                            accentClass="bg-blue-50 text-blue-600"
                            to="/versions"
                        />
                        <KpiCard
                            title="Artículos con Aval"
                            value={kpis.endorsed_articles ?? 0}
                            subtitle={`${kpis.presentation_endorsed_articles ?? 0} presentación · ${kpis.publication_endorsed_articles ?? 0} publicación`}
                            icon={CalendarIcon}
                            accentClass="bg-indigo-50 text-indigo-600"
                            to="/agenda"
                        />
                        <KpiCard
                            title="Jurados Activos"
                            value={kpis.active_committee_members ?? 0}
                            subtitle="Miembros activos del comité"
                            icon={UsersIcon}
                            accentClass="bg-amber-50 text-amber-600"
                            to="/users"
                        />
                    </section>

                    {/* Grilla 2x2 con los 4 gráficos interactivos */}
                    <section
                        aria-label="Gráficos analíticos de la conferencia"
                        className="grid grid-cols-1 gap-6 lg:grid-cols-2"
                    >
                        {/* Gráfico 1: Conteo de artículos por estado */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                            <div className="mb-4">
                                <h3 className="text-base font-bold text-gray-800">
                                    Artículos por Estado
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Distribución del flujo editorial desde postulación hasta aval de publicación.
                                </p>
                            </div>
                            {totalStatusArticles === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="📄"
                                        title="Sin artículos postulados"
                                        description="Aún no se han registrado artículos activos en la convocatoria actual."
                                    />
                                </div>
                            ) : (
                                <div className="mt-auto">
                                    <Chart
                                        type="bar"
                                        height={280}
                                        series={statusChartConfig.series}
                                        options={statusChartConfig.options}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Gráfico 2: Conteo de artículos por línea temática */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                            <div className="mb-4">
                                <h3 className="text-base font-bold text-gray-800">
                                    Artículos por Línea Temática
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Participación de envíos agrupada por área científica de la conferencia.
                                </p>
                            </div>
                            {totalThematicArticles === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="🧭"
                                        title="Sin artículos por línea temática"
                                        description="Los porcentajes por área temática aparecerán cuando se reciban postulaciones."
                                    />
                                </div>
                            ) : (
                                <div className="mt-auto">
                                    <Chart
                                        type="donut"
                                        height={280}
                                        series={thematicChartConfig.series}
                                        options={thematicChartConfig.options}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Gráfico 3: Carga de evaluaciones por miembro del comité */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                                <div>
                                    <h3 className="text-base font-bold text-gray-800">
                                        Carga de Evaluaciones por Jurado
                                    </h3>
                                    <p className="text-xs text-gray-500">
                                        Artículos asignados sobre el cupo máximo de 3 y evaluaciones ya emitidas.
                                    </p>
                                </div>
                                <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-[11px] font-semibold text-gray-600">
                                    Cupo máx: 3 / jurado
                                </span>
                            </div>
                            {workloadList.length === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="👩‍⚖️"
                                        title="No hay jurados activos registrados"
                                        description="Registra miembros del comité científico para asignar y supervisar evaluaciones."
                                    />
                                </div>
                            ) : (kpis.assigned_reviews ?? 0) === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="📋"
                                        title="Sin evaluaciones asignadas aún"
                                        description={`Hay ${workloadList.length} jurado(s) activo(s) con cupo completo disponible (0 / 3 artículos asignados).`}
                                    />
                                </div>
                            ) : (
                                <div className="max-h-[360px] overflow-y-auto pr-1">
                                    <Chart
                                        type="bar"
                                        height={Math.max(260, workloadList.length * 46)}
                                        series={workloadChartConfig.series}
                                        options={workloadChartConfig.options}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Gráfico 4: Ponencias programadas en la agenda por sala y/o día */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
                            <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-base font-bold text-gray-800">
                                            Ponencias Programadas en Agenda
                                        </h3>
                                        <span
                                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                                agendaData.agenda_status === "PUBLICADA"
                                                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                                    : "border-amber-300 bg-amber-50 text-amber-800"
                                            }`}
                                        >
                                            {agendaData.agenda_status === "PUBLICADA"
                                                ? "Publicada"
                                                : "Borrador"}
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-500">
                                        Distribución de presentaciones por sala y día de la conferencia.
                                    </p>
                                </div>

                                {agendaData.total_scheduled > 0 && (
                                    <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px] font-semibold">
                                        <button
                                            type="button"
                                            onClick={() => setAgendaGrouping("room_and_day")}
                                            className={`rounded-md px-2 py-1 transition ${
                                                agendaGrouping === "room_and_day"
                                                    ? "bg-white text-brand-600 shadow-2xs"
                                                    : "text-gray-600 hover:text-gray-900"
                                            }`}
                                        >
                                            Sala y Día
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAgendaGrouping("room")}
                                            className={`rounded-md px-2 py-1 transition ${
                                                agendaGrouping === "room"
                                                    ? "bg-white text-brand-600 shadow-2xs"
                                                    : "text-gray-600 hover:text-gray-900"
                                            }`}
                                        >
                                            Por Sala
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setAgendaGrouping("day")}
                                            className={`rounded-md px-2 py-1 transition ${
                                                agendaGrouping === "day"
                                                    ? "bg-white text-brand-600 shadow-2xs"
                                                    : "text-gray-600 hover:text-gray-900"
                                            }`}
                                        >
                                            Por Día
                                        </button>
                                    </div>
                                )}
                            </div>

                            {(agendaData.total_scheduled ?? 0) === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="🗓️"
                                        title="Sin ponencias programadas en la agenda"
                                        description={
                                            agendaData.agenda_status === "BORRADOR"
                                                ? "La agenda se encuentra en estado Borrador y aún no tiene bloques de ponencia asignados."
                                                : "No hay ponencias asignadas en las sesiones de la conferencia."
                                        }
                                    />
                                </div>
                            ) : (
                                <div className="mt-auto">
                                    <Chart
                                        type="bar"
                                        height={280}
                                        series={agendaChartConfig.series}
                                        options={agendaChartConfig.options}
                                    />
                                </div>
                            )}
                        </div>
                    </section>
                </>
            ) : (
                <>
                    {/* Tira compacta horizontal con las fechas límite vigentes */}
                    <DeadlinesCompactStrip deadlines={deadlines} />

                    {/* Tarjetas de resumen personal clicables (KPIs de Autor) */}
                    <section
                        aria-label="Resumen personal de artículos"
                        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
                    >
                        <KpiCard
                            title="Mis Artículos"
                            value={kpis.total_articles ?? 0}
                            subtitle="Postulados como autor o coautor"
                            icon={DocumentIcon}
                            accentClass="bg-brand-50 text-brand-500"
                            to="/articles"
                        />
                        <KpiCard
                            title="En Revisión / Aceptados"
                            value={kpis.in_review_or_accepted_articles ?? 0}
                            subtitle={`${kpis.in_review_articles ?? 0} en revisión · ${kpis.accepted_articles ?? 0} aceptados`}
                            icon={ChartIcon}
                            accentClass="bg-emerald-50 text-emerald-600"
                            to="/articles"
                        />
                        <KpiCard
                            title="Artículos con Aval"
                            value={kpis.endorsed_articles ?? 0}
                            subtitle={`${kpis.presentation_endorsed_articles ?? 0} presentación · ${kpis.publication_endorsed_articles ?? 0} publicación`}
                            icon={CalendarIcon}
                            accentClass="bg-indigo-50 text-indigo-600"
                            to="/agenda"
                        />
                        <KpiCard
                            title="Evaluaciones Recibidas"
                            value={kpis.reviews_received ?? 0}
                            subtitle={`De ${kpis.assigned_reviews ?? 0} revisiones asignadas (par ciego)`}
                            icon={LayersIcon}
                            accentClass="bg-blue-50 text-blue-600"
                            to="/versions"
                        />
                    </section>

                    {/* Gráfico de estado de envíos + Tarjeta de fechas límite vigentes */}
                    <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                        {/* Gráfico de distribución por estado de sus propios artículos */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-7">
                            <div className="mb-4">
                                <h3 className="text-base font-bold text-gray-800">
                                    Estado de Mis Artículos
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Distribución actual de tus postulaciones en el proceso de evaluación y avales.
                                </p>
                            </div>

                            {totalStatusArticles === 0 ? (
                                <div className="flex flex-1 items-center justify-center">
                                    <EmptyChartState
                                        icon="📝"
                                        title="Aún no tienes artículos registrados"
                                        description="Cuando postules un artículo o seas registrado como coautor, verás aquí su evolución por estado."
                                    />
                                </div>
                            ) : (
                                <div className="mt-auto">
                                    <Chart
                                        type="bar"
                                        height={300}
                                        series={statusChartConfig.series}
                                        options={statusChartConfig.options}
                                    />
                                </div>
                            )}
                        </div>

                        {/* Tarjeta con próximos vencimientos y fechas límite vigentes */}
                        <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm lg:col-span-5">
                            <div className="mb-4">
                                <h3 className="text-base font-bold text-gray-800">
                                    Fechas Límite y Cronograma Vigente
                                </h3>
                                <p className="text-xs text-gray-500">
                                    Plazos oficiales configurados para el ciclo de la conferencia.
                                </p>
                            </div>

                            <div className="flex flex-1 flex-col justify-between gap-3">
                                <ul className="flex flex-col gap-3">
                                    {deadlineRows.map((item) => (
                                        <li
                                            key={item.key}
                                            className="rounded-xl border border-gray-200 bg-gray-50/60 p-3.5"
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <p className="text-sm font-semibold text-gray-800">
                                                    {item.title}
                                                </p>
                                                <span
                                                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${item.status.badgeCls}`}
                                                >
                                                    {item.status.label}
                                                </span>
                                            </div>
                                            <p className="mt-1 text-xs text-gray-500">
                                                {item.description}
                                            </p>
                                            <p className="mt-2 text-xs font-bold text-gray-700">
                                                📅 {formatDateTime(item.dateValue)}
                                            </p>
                                        </li>
                                    ))}
                                </ul>

                                {/* Rango de fechas del evento */}
                                <div className="mt-1 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
                                            Fechas del Evento (Conferencia)
                                        </span>
                                        <span
                                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                                                deadlines.agenda_status === "PUBLICADA"
                                                    ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                                    : "border-amber-300 bg-amber-50 text-amber-800"
                                            }`}
                                        >
                                            Agenda:{" "}
                                            {deadlines.agenda_status === "PUBLICADA"
                                                ? "Publicada"
                                                : "En borrador"}
                                        </span>
                                    </div>
                                    <p className="mt-1.5 text-sm font-bold text-gray-900">
                                        {hasConferenceRange
                                            ? `${formatDateOnly(deadlines.conference_start_date)} — ${formatDateOnly(deadlines.conference_end_date)}`
                                            : "Fechas del evento por confirmar"}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </section>
                </>
            )}
        </div>
    );
}
