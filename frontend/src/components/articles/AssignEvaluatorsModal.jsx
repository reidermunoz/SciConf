import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { Check, Dices, Sparkles, Trash2, UserCheck } from 'lucide-react';
import { assignEvaluators, getSuggestedEvaluators } from '../../api/articleApi';
import useAuth from '../../hooks/useAuth';
import Tooltip from '../ui/Tooltip';
import UserAvatar from '../ui/UserAvatar';
import LoadingButton from '../ui/LoadingButton';

export default function AssignEvaluatorsModal({ isOpen, onClose, onAssigned, article }) {
    const { user: currentUser } = useAuth();
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [candidates, setCandidates] = useState([]);
    const [suggestedIds, setSuggestedIds] = useState([]);
    const [evaluatedIds, setEvaluatedIds] = useState([]);
    const [selectedIds, setSelectedIds] = useState([]);

    useEffect(() => {
        if (!isOpen || !article) return;
        let active = true;
        setLoading(true);
        getSuggestedEvaluators(article.id)
            .then((res) => {
                if (!active) return;
                setCandidates(res.data.candidates || []);
                setSuggestedIds(res.data.suggested_ids || []);
                setEvaluatedIds(res.data.evaluated_ids || []);
                setSelectedIds(res.data.assigned_ids || []);
            })
            .catch(() => {
                if (!active) return;
                toast.error('No se pudieron cargar los miembros del comité.');
                setCandidates([]);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [isOpen, article]);

    if (!isOpen || !article) return null;

    const toggleCandidate = (candidate) => {
        if (evaluatedIds.includes(candidate.id)) {
            return;
        }
        const isChecked = selectedIds.includes(candidate.id);
        if (!isChecked) {
            if (candidate.has_conflict) {
                toast.error('Conflicto de interés: es autor o coautor del artículo.');
                return;
            }
            if (candidate.is_full) {
                toast.error('Este miembro ya alcanzó el cupo máximo de 3 artículos asignados.');
                return;
            }
            if (selectedIds.length >= 3) {
                toast.error('Puedes asignar máximo 3 jurados por artículo.');
                return;
            }
            setSelectedIds((prev) => [...prev, candidate.id]);
        } else {
            setSelectedIds((prev) => prev.filter((item) => item !== candidate.id));
        }
    };

    const handleApplySuggested = () => {
        if (suggestedIds.length < 3) {
            toast.error('No hay suficientes jurados elegibles (sin conflicto y con cupo < 3) para sugerir 3.');
            return;
        }
        setSelectedIds(suggestedIds);
        toast.success('Sugerencia por línea temática aplicada');
    };

    const currentCandidate = candidates.find((c) => c.id === currentUser?.id);
    const isSelfAlreadyAssigned = Boolean(
        currentCandidate && selectedIds.includes(currentCandidate.id)
    );
    const isSelfEvaluated = Boolean(
        currentCandidate && evaluatedIds.includes(currentCandidate.id)
    );
    const isSelfLimitReached = Boolean(
        currentCandidate && !isSelfAlreadyAssigned && selectedIds.length >= 3
    );
    const isSelfDisabled =
        !currentCandidate ||
        currentCandidate.has_conflict ||
        isSelfEvaluated ||
        isSelfAlreadyAssigned ||
        currentCandidate.is_full ||
        isSelfLimitReached;
    const selfTooltip = !currentCandidate
        ? ''
        : currentCandidate.has_conflict
        ? 'Conflicto de interés: eres autor o coautor del artículo'
        : isSelfEvaluated
        ? 'Ya enviaste tu evaluación para este artículo'
        : isSelfAlreadyAssigned
        ? 'Ya estás asignado como jurado en este artículo'
        : currentCandidate.is_full
        ? 'Ya tienes 3 artículos asignados'
        : isSelfLimitReached
        ? 'Este artículo ya tiene 3 jurados seleccionados'
        : 'Asignarte como jurado en este artículo';

    const handleSelfAssign = () => {
        if (!currentCandidate || isSelfDisabled) return;
        toggleCandidate(currentCandidate);
    };

    const handleRandomAssign = () => {
        const baseIds = selectedIds.length >= 3 ? [...evaluatedIds] : [...selectedIds];
        const needed = 3 - baseIds.length;

        if (needed <= 0) {
            toast('Los 3 jurados ya completaron su evaluación y no pueden modificarse.');
            return;
        }

        const eligible = candidates.filter(
            (c) => !c.has_conflict && !c.is_full && !baseIds.includes(c.id)
        );

        if (eligible.length === 0) {
            toast.error('No hay más jurados elegibles disponibles (sin conflicto ni cupo lleno).');
            return;
        }

        // Selección aleatoria (Fisher-Yates) solo en el estado local hasta completar 3 jurados
        const shuffled = [...eligible];
        for (let i = shuffled.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }

        const pickedIds = shuffled.slice(0, needed).map((c) => c.id);
        const nextSelected = [...baseIds, ...pickedIds];
        setSelectedIds(nextSelected);

        if (nextSelected.length === 3) {
            toast.success('Jurados preseleccionados aleatoriamente. Confirma con Guardar (3/3).');
        } else {
            toast(`Se preseleccionaron ${nextSelected.length} de 3 jurados elegibles disponibles.`);
        }
    };

    const handleClearPending = () => {
        setSelectedIds(evaluatedIds);
    };

    const hasPendingSelected = selectedIds.some((id) => !evaluatedIds.includes(id));
    const isClearingOnly =
        selectedIds.length === evaluatedIds.length &&
        evaluatedIds.every((id) => selectedIds.includes(id));
    const canSave = selectedIds.length === 3 || isClearingOnly;

    const handleSaveManual = async (e) => {
        e.preventDefault();
        if (!canSave) {
            toast.error('Debes seleccionar exactamente 3 jurados o limpiar los pendientes.');
            return;
        }
        setSaving(true);
        try {
            const res = await assignEvaluators(article.id, selectedIds);
            toast.success(res.data?.message || 'Jurados actualizados correctamente');
            onAssigned(res.data?.article);
            onClose();
        } catch (err) {
            toast.error(err.response?.data?.error || 'Error al actualizar los jurados.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
                <div className="mb-4 flex items-start justify-between border-b border-gray-100 pb-3">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900">Asignar Jurados</h3>
                        <p className="mt-0.5 text-xs text-gray-500 line-clamp-1">{article.title}</p>
                        <span className="mt-1.5 inline-block rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-medium text-blue-700 border border-blue-200">
                            {article.thematic_line}
                        </span>
                    </div>
                    <button
                        type="button"
                        onClick={() => !saving && onClose()}
                        disabled={saving}
                        aria-label="Cerrar modal"
                        className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        ✕
                    </button>
                </div>

                {/* Acciones rápidas: Sugerencia por temática, Autoasignarme, Aleatoria, Quitar todos */}
                <div className="mb-4 flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={handleApplySuggested}
                        disabled={loading || saving}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 transition disabled:opacity-50"
                    >
                        <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Sugerir por temática</span>
                    </button>
                    {currentCandidate && (
                        <Tooltip
                            text={selfTooltip}
                            position="bottom"
                            align="center"
                        >
                            <button
                                type="button"
                                onClick={handleSelfAssign}
                                disabled={loading || saving || isSelfDisabled}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                    isSelfAlreadyAssigned
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                                }`}
                            >
                                {isSelfAlreadyAssigned ? (
                                    <>
                                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                                        <span>Autoasignado</span>
                                    </>
                                ) : (
                                    <>
                                        <UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                                        <span>Autoasignarme</span>
                                    </>
                                )}
                            </button>
                        </Tooltip>
                    )}
                    <button
                        type="button"
                        onClick={handleRandomAssign}
                        disabled={loading || saving}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition disabled:opacity-50"
                    >
                        <Dices className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Asignación aleatoria</span>
                    </button>
                    {hasPendingSelected && (
                        <button
                            type="button"
                            onClick={handleClearPending}
                            disabled={loading || saving}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition disabled:opacity-50"
                        >
                            <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Quitar todos</span>
                        </button>
                    )}
                </div>

                <form onSubmit={handleSaveManual}>
                    {loading ? (
                        <p className="py-8 text-center text-sm text-gray-500">Cargando miembros del comité...</p>
                    ) : candidates.length === 0 ? (
                        <p className="py-8 text-center text-sm text-gray-500">
                            No hay miembros del comité científico disponibles.
                        </p>
                    ) : (
                        <div className="max-h-72 overflow-y-auto flex flex-col gap-2 pr-1">
                            {candidates.map((c) => {
                                const checked = selectedIds.includes(c.id);
                                const isSuggested = suggestedIds.includes(c.id);
                                const hasEvaluated = evaluatedIds.includes(c.id);
                                const limitReached = !checked && selectedIds.length >= 3;
                                const isDisabled =
                                    saving ||
                                    hasEvaluated ||
                                    (!checked && (c.has_conflict || c.is_full || limitReached));

                                return (
                                    <label
                                        key={c.id}
                                        className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                                            checked
                                                ? 'border-brand-500 bg-brand-50/60'
                                                : isDisabled
                                                ? 'border-gray-200 bg-gray-50/80 opacity-65 cursor-not-allowed'
                                                : 'border-gray-200 bg-white hover:bg-gray-50 cursor-pointer'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3">
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                disabled={isDisabled}
                                                onChange={() => toggleCandidate(c)}
                                                className="size-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 disabled:cursor-not-allowed"
                                            />
                                            <UserAvatar
                                                src={
                                                    c.is_current_user
                                                        ? currentUser?.avatar || c.avatar
                                                        : c.avatar
                                                }
                                                name={c.full_name}
                                                size="sm"
                                                variant="brand"
                                            />
                                            <div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-sm font-semibold text-gray-800">{c.full_name}</span>
                                                    {c.is_current_user && (
                                                        <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">
                                                            Tú
                                                        </span>
                                                    )}
                                                    {hasEvaluated && (
                                                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                                            Ya evaluó
                                                        </span>
                                                    )}
                                                    {c.has_conflict && (
                                                        <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                                                            Conflicto de interés
                                                        </span>
                                                    )}
                                                    {!c.has_conflict && c.is_full && (
                                                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                                            Cupo lleno
                                                        </span>
                                                    )}
                                                    {!c.has_conflict && !c.is_full && c.has_thematic_expertise && (
                                                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                                                            Experto en temática
                                                        </span>
                                                    )}
                                                    {!c.has_conflict && !c.is_full && isSuggested && (
                                                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 border border-blue-200">
                                                            Sugerido
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-gray-500">{c.email}</p>
                                            </div>
                                        </div>
                                        <div className="text-right text-[11px] text-gray-500 whitespace-nowrap">
                                            <p className="font-medium text-gray-700">
                                                {c.thematic_reviews_count} en temática
                                            </p>
                                            <p className={c.total_assigned_count >= 3 ? 'font-semibold text-amber-700' : ''}>
                                                {c.total_assigned_count} / 3 asignados
                                            </p>
                                        </div>
                                    </label>
                                );
                            })}
                        </div>
                    )}

                    <div className="mt-5 flex items-center justify-between border-t border-gray-100 pt-4">
                        <span className="text-xs text-gray-500">
                            Seleccionados: <strong>{selectedIds.length}</strong> / 3
                        </span>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={saving}
                                className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                Cancelar
                            </button>
                            <LoadingButton
                                type="submit"
                                loading={saving}
                                loadingText="Guardando..."
                                disabled={loading || !canSave}
                                variant="primary"
                                size="md"
                            >
                                Guardar ({selectedIds.length}/3)
                            </LoadingButton>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    );
}
