import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle } from 'lucide-react';
import PickerInput from '../ui/PickerInput';
import Tooltip from '../ui/Tooltip';
import LoadingButton from '../ui/LoadingButton';

const formatTimeForInput = (timeStr, fallback = '08:00') => {
    if (!timeStr) return fallback;
    return String(timeStr).slice(0, 5);
};

const addMinutesToTimeStr = (timeStr, minutesToAdd = 45) => {
    const clean = formatTimeForInput(timeStr, '08:00');
    const [h, m] = clean.split(':').map(Number);
    const total = h * 60 + m + Number(minutesToAdd || 45);
    const nh = Math.min(23, Math.floor(total / 60));
    const nm = total % 60;
    return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
};

export default function SlotModal({
    isOpen,
    onClose,
    onSubmitSlot,
    session = null,
    slotToEdit = null,
    preselectedArticle = null,
    eligibleArticles = [],
    sessions = [],
    config = null,
    saving = false,
}) {
    const durationMinutes = config?.presentation_duration_minutes || 45;

    const [selectedSessionId, setSelectedSessionId] = useState('');
    const [selectedArticleId, setSelectedArticleId] = useState('');
    const [presenter, setPresenter] = useState('');
    const [startTime, setStartTime] = useState('08:00');
    const [endTime, setEndTime] = useState('08:45');

    const activeSession =
        sessions.find((s) => Number(s.id) === Number(selectedSessionId)) || session || null;

    // Filtrar sesiones compatibles si ya hay un artículo preseleccionado
    const compatibleSessions = preselectedArticle
        ? sessions.filter((s) => s.thematic_line === preselectedArticle.thematic_line)
        : sessions;

    // Filtrar artículos elegibles que coincidan con la línea temática de la sesión seleccionada
    const matchingArticles = activeSession
        ? eligibleArticles.filter((a) => a.thematic_line === activeSession.thematic_line)
        : eligibleArticles;

    useEffect(() => {
        if (!isOpen) return;

        if (slotToEdit) {
            setSelectedSessionId(slotToEdit.session);
            setSelectedArticleId(slotToEdit.article);
            setPresenter(slotToEdit.presenter || slotToEdit.author_name || '');
            setStartTime(formatTimeForInput(slotToEdit.start_time, '08:00'));
            setEndTime(formatTimeForInput(slotToEdit.end_time, '08:45'));
            return;
        }

        const initialSess =
            session ||
            (preselectedArticle
                ? compatibleSessions[0] || null
                : sessions[0] || null);

        setSelectedSessionId(initialSess?.id || '');

        const initialArt =
            preselectedArticle ||
            (initialSess
                ? eligibleArticles.find((a) => a.thematic_line === initialSess.thematic_line)
                : eligibleArticles[0]) ||
            null;

        setSelectedArticleId(initialArt?.id || '');
        setPresenter(initialArt?.author_name || '');

        // Calcular siguiente horario sugerido dentro de la sesión
        if (initialSess) {
            const existingSlots = [...(initialSess.slots || [])].sort((a, b) =>
                String(a.start_time).localeCompare(String(b.start_time))
            );
            const lastEnd =
                existingSlots.length > 0
                    ? formatTimeForInput(existingSlots[existingSlots.length - 1].end_time)
                    : formatTimeForInput(initialSess.start_time, '08:00');
            const suggestedEnd = addMinutesToTimeStr(lastEnd, durationMinutes);
            const sessionEnd = formatTimeForInput(initialSess.end_time, '12:00');
            setStartTime(lastEnd);
            setEndTime(suggestedEnd <= sessionEnd ? suggestedEnd : sessionEnd);
        } else {
            setStartTime('08:00');
            setEndTime(addMinutesToTimeStr('08:00', durationMinutes));
        }
    }, [isOpen, slotToEdit, session, preselectedArticle]);

    if (!isOpen) return null;

    const handleSessionChange = (newSessionId) => {
        setSelectedSessionId(newSessionId);
        const targetSess = sessions.find((s) => Number(s.id) === Number(newSessionId));
        if (!targetSess) return;

        // Si no estamos editando ni tenemos artículo fijo, seleccionar el primer artículo de esa línea temática
        if (!slotToEdit && !preselectedArticle) {
            const firstMatch = eligibleArticles.find(
                (a) => a.thematic_line === targetSess.thematic_line
            );
            setSelectedArticleId(firstMatch?.id || '');
            setPresenter(firstMatch?.author_name || '');
        }

        const existingSlots = [...(targetSess.slots || [])].sort((a, b) =>
            String(a.start_time).localeCompare(String(b.start_time))
        );
        const lastEnd =
            existingSlots.length > 0
                ? formatTimeForInput(existingSlots[existingSlots.length - 1].end_time)
                : formatTimeForInput(targetSess.start_time, '08:00');
        const suggestedEnd = addMinutesToTimeStr(lastEnd, durationMinutes);
        const sessionEnd = formatTimeForInput(targetSess.end_time, '12:00');
        setStartTime(lastEnd);
        setEndTime(suggestedEnd <= sessionEnd ? suggestedEnd : sessionEnd);
    };

    const handleArticleChange = (newArtId) => {
        setSelectedArticleId(newArtId);
        const found = eligibleArticles.find((a) => Number(a.id) === Number(newArtId));
        if (found) {
            setPresenter(found.author_name || '');
        }
    };

    const handleStartTimeChange = (newStart) => {
        setStartTime(newStart);
        const autoEnd = addMinutesToTimeStr(newStart, durationMinutes);
        if (activeSession) {
            const sessionEnd = formatTimeForInput(activeSession.end_time, '18:00');
            setEndTime(autoEnd <= sessionEnd ? autoEnd : sessionEnd);
        } else {
            setEndTime(autoEnd);
        }
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!selectedSessionId) {
            toast.error('Debes seleccionar una sesión temática.');
            return;
        }
        if (!selectedArticleId) {
            toast.error('Debes seleccionar un artículo con aval.');
            return;
        }
        onSubmitSlot({
            session: Number(selectedSessionId),
            article: Number(selectedArticleId),
            presenter: presenter.trim(),
            start_time: startTime,
            end_time: endTime,
        });
    };

    // Opciones de ponente para el artículo actual (autor principal + coautores)
    const currentArticleObj =
        preselectedArticle ||
        eligibleArticles.find((a) => Number(a.id) === Number(selectedArticleId)) ||
        null;

    const presenterSuggestions = [];
    if (currentArticleObj) {
        if (currentArticleObj.author_name) {
            presenterSuggestions.push(currentArticleObj.author_name);
        }
        (currentArticleObj.coauthors || []).forEach((co) => {
            const fullName = `${co.first_name} ${co.last_name}`.trim();
            if (fullName && !presenterSuggestions.includes(fullName)) {
                presenterSuggestions.push(fullName);
            }
        });
    } else if (slotToEdit) {
        if (slotToEdit.author_name) presenterSuggestions.push(slotToEdit.author_name);
        (slotToEdit.coauthors || []).forEach((co) => {
            const fullName = `${co.first_name} ${co.last_name}`.trim();
            if (fullName && !presenterSuggestions.includes(fullName)) {
                presenterSuggestions.push(fullName);
            }
        });
    }

    // Detección visual proactiva de cruces de horario en la misma sala o de autor/ponente en salas paralelas
    const conflictAlerts = (() => {
        if (!activeSession || !startTime || !endTime || startTime >= endTime) return [];
        const alerts = [];

        const buildTokens = (artLike, presName = '') => {
            const set = new Set();
            if (artLike?.author_id || artLike?.author) {
                set.add(`id:${artLike.author_id || artLike.author}`);
            }
            if (artLike?.author_email) {
                set.add(`email:${String(artLike.author_email).trim().toLowerCase()}`);
            }
            if (artLike?.author_name) {
                set.add(`name:${String(artLike.author_name).trim().toLowerCase()}`);
            }
            (artLike?.coauthors || []).forEach((co) => {
                if (co.email) set.add(`email:${String(co.email).trim().toLowerCase()}`);
                const full = `${co.first_name || ''} ${co.last_name || ''}`.trim().toLowerCase();
                if (full) set.add(`name:${full}`);
            });
            if (presName && presName.trim()) {
                set.add(`name:${presName.trim().toLowerCase()}`);
            }
            return set;
        };

        const targetArt = currentArticleObj || slotToEdit;
        const targetTokens = targetArt ? buildTokens(targetArt, presenter) : new Set();

        const sameDaySessions = sessions.filter((s) => s.date === activeSession.date);
        for (const sess of sameDaySessions) {
            for (const other of sess.slots || []) {
                if (slotToEdit && Number(other.id) === Number(slotToEdit.id)) continue;
                const oStart = formatTimeForInput(other.start_time);
                const oEnd = formatTimeForInput(other.end_time);
                const overlaps = startTime < oEnd && endTime > oStart;
                if (!overlaps) continue;

                if (Number(sess.room) === Number(activeSession.room)) {
                    alerts.push(
                        `Cruce en ${sess.room_name}: se solapa con "${other.article_title}" (${oStart} - ${oEnd}).`
                    );
                } else if (targetTokens.size > 0) {
                    const otherTokens = buildTokens(other, other.presenter);
                    const hasSharedPerson = [...targetTokens].some((t) => otherTokens.has(t));
                    if (hasSharedPerson) {
                        alerts.push(
                            `Conflicto de autor/ponente en sala paralela: un participante ya está programado en "${sess.room_name}" con "${other.article_title}" (${oStart} - ${oEnd}).`
                        );
                    }
                }
            }
        }
        return alerts;
    })();

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
                <div className="mb-4 flex items-center justify-between border-b pb-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-800">
                            {slotToEdit ? 'Editar Ponencia Programada' : 'Asignar Ponencia a Sesión'}
                        </h3>
                        <p className="text-xs text-gray-500">
                            El servidor validará que coincida la línea temática y no existan cruces de sala ni de autor/ponente.
                        </p>
                    </div>
                    <Tooltip text="Cerrar modal" position="bottom" align="right">
                        <button
                            type="button"
                            onClick={() => !saving && onClose()}
                            disabled={saving}
                            aria-label="Cerrar modal"
                            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            ✕
                        </button>
                    </Tooltip>
                </div>

                <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 text-sm">
                    {/* Selección de Sesión */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                            Sesión Temática *
                        </label>
                        <select
                            required
                            value={selectedSessionId}
                            onChange={(e) => handleSessionChange(e.target.value)}
                            disabled={Boolean(session && !preselectedArticle && !slotToEdit) || saving}
                            className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500 disabled:bg-gray-100 disabled:cursor-not-allowed"
                        >
                            <option value="">Seleccionar sesión...</option>
                            {compatibleSessions.map((s) => (
                                <option key={s.id} value={s.id}>
                                    [{s.date}] {s.room_name} ({formatTimeForInput(s.start_time)}-{formatTimeForInput(s.end_time)}) — {s.title} ({s.thematic_line})
                                </option>
                            ))}
                        </select>
                        {preselectedArticle && compatibleSessions.length === 0 && (
                            <p className="mt-1 text-[11px] text-rose-600">
                                No hay sesiones creadas para la línea temática "{preselectedArticle.thematic_line}". Crea primero una sesión de esa línea temática.
                            </p>
                        )}
                    </div>

                    {/* Selección de Artículo */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                            Artículo con Aval *
                        </label>
                        {slotToEdit ? (
                            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs">
                                <p className="font-semibold text-gray-800">{slotToEdit.article_title}</p>
                                <p className="text-gray-500 mt-0.5">
                                    Línea temática: {slotToEdit.article_thematic_line} · Autor: {slotToEdit.author_name}
                                </p>
                            </div>
                        ) : preselectedArticle ? (
                            <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-xs">
                                <p className="font-semibold text-gray-800">{preselectedArticle.title}</p>
                                <p className="text-gray-600 mt-0.5">
                                    Línea: <strong>{preselectedArticle.thematic_line}</strong> · Autor: {preselectedArticle.author_name}
                                </p>
                            </div>
                        ) : (
                            <>
                                <select
                                    required
                                    disabled={saving}
                                    value={selectedArticleId}
                                    onChange={(e) => handleArticleChange(e.target.value)}
                                    className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                >
                                    <option value="">
                                        {matchingArticles.length === 0
                                            ? 'No hay artículos pendientes en esta línea temática'
                                            : 'Seleccionar artículo elegible...'}
                                    </option>
                                    {matchingArticles.map((art) => (
                                        <option key={art.id} value={art.id}>
                                            {art.title} — ({art.author_name}) [{art.status}]
                                        </option>
                                    ))}
                                </select>
                                {conflictAlerts.length > 0 && (
                        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 space-y-1">
                            <p className="flex items-center gap-1.5 font-bold text-rose-900">
                                <AlertTriangle className="size-4 shrink-0 text-rose-600" aria-hidden="true" />
                                <span>Alerta de conflicto detectado</span>
                            </p>
                            {conflictAlerts.map((msg, idx) => (
                                <p key={idx} className="leading-snug">
                                    • {msg}
                                </p>
                            ))}
                        </div>
                    )}

                    {activeSession && (
                                    <p className="mt-1 text-[11px] text-gray-500">
                                        Mostrando artículos con aval de la línea <strong>{activeSession.thematic_line}</strong>.
                                    </p>
                                )}
                            </>
                        )}
                    </div>

                    {/* Ponente */}
                    <div>
                        <label className="mb-1 block text-xs font-semibold text-gray-700">
                            Ponente designado *
                        </label>
                        <input
                            type="text"
                            required
                            disabled={saving}
                            value={presenter}
                            onChange={(e) => setPresenter(e.target.value)}
                            placeholder="Nombre del autor o coautor que expondrá..."
                            className="h-10 w-full rounded-lg border border-gray-300 px-3 text-xs outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                        />
                        {presenterSuggestions.length > 1 && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-gray-500">Autores registrados:</span>
                                {presenterSuggestions.map((name) => (
                                    <button
                                        key={name}
                                        type="button"
                                        disabled={saving}
                                        onClick={() => setPresenter(name)}
                                        className={`rounded-md border px-2 py-0.5 text-[11px] transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                            presenter === name
                                                ? 'border-brand-400 bg-brand-50 font-semibold text-brand-700'
                                                : 'border-gray-200 bg-gray-50 text-gray-600 hover:bg-gray-100'
                                        }`}
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Horario de Inicio y Fin */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Hora inicio ponencia *
                            </label>
                            <PickerInput
                                type="time"
                                required
                                disabled={saving}
                                value={startTime}
                                onChange={(e) => handleStartTimeChange(e.target.value)}
                            />
                        </div>
                        <div>
                            <label className="mb-1 block text-xs font-semibold text-gray-700">
                                Hora fin ponencia *
                            </label>
                            <PickerInput
                                type="time"
                                required
                                disabled={saving}
                                value={endTime}
                                onChange={(e) => setEndTime(e.target.value)}
                            />
                        </div>
                    </div>

                    {conflictAlerts.length > 0 && (
                        <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 space-y-1">
                            <p className="flex items-center gap-1.5 font-bold text-rose-900">
                                <AlertTriangle className="size-4 shrink-0 text-rose-600" aria-hidden="true" />
                                <span>Alerta de conflicto detectado</span>
                            </p>
                            {conflictAlerts.map((msg, idx) => (
                                <p key={idx} className="leading-snug">
                                    • {msg}
                                </p>
                            ))}
                        </div>
                    )}

                    {activeSession && (
                        <div className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-[11px] text-gray-600">
                            Rango de la sesión en <strong>{activeSession.room_name}</strong>:{' '}
                            <strong>
                                {formatTimeForInput(activeSession.start_time)} -{' '}
                                {formatTimeForInput(activeSession.end_time)}
                            </strong>{' '}
                            (Duración estándar: {durationMinutes} min)
                        </div>
                    )}

                    <div className="mt-2 flex justify-end gap-2 border-t pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={saving}
                            className="h-10 rounded-lg border border-gray-300 px-4 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Cancelar
                        </button>
                        <LoadingButton
                            type="submit"
                            loading={saving}
                            loadingText="Guardando..."
                            disabled={!selectedSessionId || !selectedArticleId}
                            variant="primary"
                            size="md"
                            className="text-xs font-semibold"
                        >
                            {slotToEdit ? 'Guardar cambios' : 'Programar ponencia'}
                        </LoadingButton>
                    </div>
                </form>
            </div>
        </div>
    );
}
