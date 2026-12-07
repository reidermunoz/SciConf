import { useState, useEffect } from 'react';
import { Bell, CalendarClock, Loader2 } from 'lucide-react';
import UserAvatar from '../ui/UserAvatar';

const formatDeadlineDate = (isoStr) => {
    if (!isoStr) return 'Sin fecha límite configurada';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return 'Sin fecha límite configurada';
    return d.toLocaleString('es-CO', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

export default function ReminderEvaluatorsModal({
    preview,
    deadlines = null,
    sending = false,
    onClose,
    onConfirm,
}) {
    const evaluators = preview?.evaluators || [];
    const [selectedIds, setSelectedIds] = useState(() => evaluators.map((ev) => ev.id));

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape' && !sending && onClose) {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [sending, onClose]);

    if (!preview) return null;

    const canSend = Boolean(preview.can_send) && evaluators.length > 0;
    const deadlineIso = preview.reviews_deadline || deadlines?.reviews_deadline || null;

    const selectedEvaluators = evaluators.filter((ev) => selectedIds.includes(ev.id));
    const selectedCount = selectedEvaluators.length;
    const selectedReviewsCount = selectedEvaluators.reduce(
        (acc, ev) => acc + (ev.articles?.length || 0),
        0
    );
    const allSelected = evaluators.length > 0 && selectedCount === evaluators.length;

    const toggleEvaluator = (id) => {
        if (sending) return;
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const toggleSelectAll = () => {
        if (sending) return;
        setSelectedIds(allSelected ? [] : evaluators.map((ev) => ev.id));
    };

    const handleBackdropClick = () => {
        if (!sending && onClose) {
            onClose();
        }
    };

    return (
        <div
            onClick={handleBackdropClick}
            role="dialog"
            aria-modal="true"
            aria-labelledby="reminder-modal-title"
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl transition-all"
            >
                {/* Cabecera con ícono de campana en círculo ámbar suave */}
                <div className="flex items-start gap-4">
                    <div className="flex size-11 shrink-0 items-center justify-center rounded-full border border-amber-200/70 bg-amber-50 text-amber-600">
                        <Bell className="size-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h3
                            id="reminder-modal-title"
                            className="text-base font-bold text-slate-900"
                        >
                            Recordatorio a evaluadores
                        </h3>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                            <CalendarClock className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                            <span>
                                Fecha límite de evaluación:{' '}
                                <strong className="font-semibold text-slate-700">
                                    {formatDeadlineDate(deadlineIso)}
                                </strong>
                            </span>
                        </p>
                    </div>
                </div>

                {/* Cuerpo del modal */}
                <div className="mt-4 text-sm leading-relaxed text-slate-600">
                    {!preview.can_send ? (
                        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-sm text-rose-800">
                            {preview.message}
                        </div>
                    ) : evaluators.length === 0 ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-sm text-emerald-800">
                            Todos los jurados ya entregaron sus evaluaciones. No hay recordatorios por enviar.
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {/* Resumen superior dinámico con pluralización real */}
                            <p className="text-sm text-slate-600">
                                {selectedCount === 0 ? (
                                    <span className="text-amber-700 font-medium">
                                        Selecciona al menos un evaluador para enviar el recordatorio.
                                    </span>
                                ) : (
                                    <>
                                        Se enviará un correo a{' '}
                                        <strong className="font-semibold text-slate-900">
                                            {selectedCount} {selectedCount === 1 ? 'jurado' : 'jurados'}
                                        </strong>{' '}
                                        con{' '}
                                        <strong className="font-semibold text-slate-900">
                                            {selectedReviewsCount}{' '}
                                            {selectedReviewsCount === 1
                                                ? 'evaluación pendiente'
                                                : 'evaluaciones pendientes'}
                                        </strong>
                                        . Quienes ya entregaron no recibirán el correo.
                                    </>
                                )}
                            </p>

                            {/* Encabezado de selección */}
                            <div className="flex items-center justify-between text-xs text-slate-500">
                                <span>
                                    Destinatarios ({selectedCount} de {evaluators.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={toggleSelectAll}
                                    disabled={sending}
                                    className="font-semibold text-amber-700 hover:text-amber-800 hover:underline disabled:opacity-50"
                                >
                                    {allSelected ? 'Deseleccionar todos' : 'Seleccionar todos'}
                                </button>
                            </div>

                            {/* Lista de evaluadores con scroll controlado y selección individual */}
                            <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 rounded-xl border border-slate-200 bg-slate-50/60">
                                {evaluators.map((ev) => {
                                    const checked = selectedIds.includes(ev.id);
                                    const pendingCount = ev.articles?.length || 0;
                                    return (
                                        <label
                                            key={ev.id}
                                            className={`flex cursor-pointer items-center justify-between gap-3 py-2.5 px-3 transition ${
                                                checked ? 'bg-white/90 hover:bg-amber-50/30' : 'opacity-65 hover:bg-white/60'
                                            } ${sending ? 'cursor-not-allowed' : ''}`}
                                        >
                                            <div className="flex min-w-0 flex-1 items-center gap-3">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    disabled={sending}
                                                    onChange={() => toggleEvaluator(ev.id)}
                                                    className="size-4 shrink-0 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                                                />
                                                <UserAvatar
                                                    src={ev.avatar}
                                                    name={ev.name}
                                                    size="sm"
                                                    variant="brand"
                                                />
                                                <div className="min-w-0 flex-1">
                                                    <p className="truncate text-sm font-semibold text-slate-800">
                                                        {ev.name}
                                                    </p>
                                                    <p className="truncate text-xs text-slate-500">
                                                        {ev.email}
                                                    </p>
                                                </div>
                                            </div>
                                            <span className="shrink-0 rounded-full border border-amber-200/80 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                                                {pendingCount}{' '}
                                                {pendingCount === 1 ? 'pendiente' : 'pendientes'}
                                            </span>
                                        </label>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                {/* Botones de acción */}
                <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                    {canSend ? (
                        <>
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={sending}
                                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={() => onConfirm(selectedIds)}
                                disabled={sending || selectedCount === 0}
                                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {sending && (
                                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                                )}
                                <span>
                                    {sending ? 'Enviando...' : 'Enviar recordatorios'}
                                </span>
                            </button>
                        </>
                    ) : (
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-amber-700"
                        >
                            Entendido
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}
