import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { Calendar, CheckCircle2, Plus, Trash2, X } from "lucide-react";
import {
    createConference,
    activateConference,
    deleteConference,
} from "../../api/articleApi";
import LoadingButton from "../ui/LoadingButton";

export default function ConferenceModal({
    isOpen,
    onClose,
    conferences = [],
    activeConferenceId,
    isAdmin,
    onSelectConference,
    onUpdated,
}) {
    const [name, setName] = useState("");
    const [year, setYear] = useState(String(new Date().getFullYear() + 1));
    const [description, setDescription] = useState("");
    const [setAsDefault, setSetAsDefault] = useState(true);
    const [creating, setCreating] = useState(false);
    const [busyId, setBusyId] = useState(null);

    useEffect(() => {
        if (!isOpen) return;
        const maxYear = conferences.reduce(
            (acc, c) => Math.max(acc, Number(c.year) || 0),
            new Date().getFullYear()
        );
        const suggestedYear = maxYear + 1;
        setYear(String(suggestedYear));
        setName(`SciConf ${suggestedYear}`);
        setDescription("");
        setSetAsDefault(true);
    }, [isOpen, conferences]);

    if (!isOpen) return null;

    const handleCreate = async (e) => {
        e.preventDefault();
        const trimmedName = name.trim();
        const numericYear = Number(year);
        if (!trimmedName) {
            toast.error("Ingresa un nombre para la nueva edición.");
            return;
        }
        if (!numericYear || numericYear < 2000 || numericYear > 2100) {
            toast.error("Ingresa un año válido entre 2000 y 2100.");
            return;
        }
        setCreating(true);
        try {
            const res = await createConference({
                name: trimmedName,
                year: numericYear,
                description: description.trim(),
                is_active: setAsDefault,
            });
            toast.success(`Edición "${res.data.name}" creada exitosamente`);
            if (onUpdated) await onUpdated(res.data.id);
        } catch (err) {
            const data = err.response?.data;
            const msg =
                data?.error ||
                data?.detail ||
                (data && typeof data === "object" ? Object.values(data).flat().join(" ") : null) ||
                "No se pudo crear la edición.";
            toast.error(msg);
        } finally {
            setCreating(false);
        }
    };

    const handleActivate = async (conf) => {
        setBusyId(conf.id);
        try {
            await activateConference(conf.id);
            toast.success(`"${conf.name}" ahora es la edición activa por defecto`);
            if (onUpdated) await onUpdated(conf.id);
        } catch (err) {
            toast.error(err.response?.data?.error || "No se pudo activar la edición.");
        } finally {
            setBusyId(null);
        }
    };

    const handleDelete = async (conf) => {
        setBusyId(conf.id);
        try {
            await deleteConference(conf.id);
            toast.success(`Edición "${conf.name}" eliminada`);
            if (onUpdated) await onUpdated(null);
        } catch (err) {
            toast.error(err.response?.data?.error || "No se pudo eliminar la edición.");
        } finally {
            setBusyId(null);
        }
    };

    return (
        <div
            onClick={() => !creating && onClose()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="conference-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
            >
                {/* Cabecera */}
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
                    <div>
                        <h3 id="conference-modal-title" className="text-lg font-bold text-slate-900">
                            Ediciones de conferencia
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500">
                            Administra múltiples ediciones (años) con artículos, fechas límite, jurados y agendas independientes.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={creating}
                        aria-label="Cerrar"
                        className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
                    >
                        <X className="size-5" />
                    </button>
                </div>

                <div className="flex-1 space-y-6 overflow-y-auto p-6">
                    {/* Listado de ediciones */}
                    <div>
                        <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                            Ediciones registradas ({conferences.length})
                        </h4>
                        <div className="space-y-2">
                            {conferences.map((conf) => {
                                const isViewing = Number(conf.id) === Number(activeConferenceId);
                                const isBusy = busyId === conf.id;
                                return (
                                    <div
                                        key={conf.id}
                                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 transition ${
                                            isViewing
                                                ? "border-brand-300 bg-brand-50/40"
                                                : "border-slate-200 bg-white hover:bg-slate-50/60"
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Calendar className="size-4 text-brand-600 shrink-0" />
                                                <span className="text-sm font-semibold text-slate-900">
                                                    {conf.name}
                                                </span>
                                                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                                    {conf.year}
                                                </span>
                                                {conf.is_active && (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                                        <CheckCircle2 className="size-3" />
                                                        Activa
                                                    </span>
                                                )}
                                                {isViewing && (
                                                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                                                        En vista actual
                                                    </span>
                                                )}
                                            </div>
                                            <p className="mt-1 text-xs text-slate-500">
                                                {conf.articles_count ?? 0} artículo(s) · Agenda:{" "}
                                                {conf.agenda_status === "PUBLICADA" ? "Publicada" : "Borrador"}
                                                {conf.description ? ` · ${conf.description}` : ""}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {!isViewing && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        onSelectConference(conf.id);
                                                        onClose();
                                                    }}
                                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                                                >
                                                    Cambiar a esta
                                                </button>
                                            )}
                                            {!conf.is_active && (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleActivate(conf)}
                                                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                                                >
                                                    Marcar activa
                                                </button>
                                            )}
                                            {isAdmin && conferences.length > 1 && (conf.articles_count ?? 0) === 0 && (
                                                <button
                                                    type="button"
                                                    disabled={isBusy}
                                                    onClick={() => handleDelete(conf)}
                                                    aria-label="Eliminar edición"
                                                    className="inline-flex size-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                                                >
                                                    <Trash2 className="size-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Formulario para crear nueva edición */}
                    <form
                        onSubmit={handleCreate}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5"
                    >
                        <div className="flex items-center gap-2">
                            <Plus className="size-4 text-brand-600" />
                            <h4 className="text-sm font-bold text-slate-800">
                                Crear nueva edición de conferencia
                            </h4>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                                <label className="mb-1 block text-xs font-semibold text-slate-700">
                                    Nombre de la edición
                                </label>
                                <input
                                    type="text"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    placeholder="Ej: SciConf 2027"
                                    required
                                    disabled={creating}
                                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-semibold text-slate-700">
                                    Año
                                </label>
                                <input
                                    type="number"
                                    min="2000"
                                    max="2100"
                                    value={year}
                                    onChange={(e) => setYear(e.target.value)}
                                    required
                                    disabled={creating}
                                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500"
                                />
                            </div>
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">
                                Descripción (opcional)
                            </label>
                            <input
                                type="text"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Ej: Conferencia Internacional de Ingeniería de Software 2027"
                                disabled={creating}
                                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500"
                            />
                        </div>
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                            <input
                                type="checkbox"
                                checked={setAsDefault}
                                onChange={(e) => setSetAsDefault(e.target.checked)}
                                disabled={creating}
                                className="size-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                            />
                            Establecer como edición activa por defecto para todos los usuarios
                        </label>
                        <div className="flex justify-end">
                            <LoadingButton
                                type="submit"
                                loading={creating}
                                loadingText="Creando..."
                                variant="primary"
                                size="sm"
                                className="px-4"
                            >
                                Crear edición
                            </LoadingButton>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
}
