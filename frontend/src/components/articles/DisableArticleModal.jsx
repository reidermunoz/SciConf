import { useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle } from 'lucide-react';
import { disableArticle } from '../../api/articleApi';
import ConfirmActionModal from '../common/ConfirmActionModal';
import LoadingButton from '../ui/LoadingButton';

export default function DisableArticleModal({ isOpen, onClose, onUpdated, article }) {
    const [reason, setReason] = useState(article?.deactivation_reason || '');
    const [loading, setLoading] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);

    if (!isOpen || !article) return null;

    const isCurrentlyActive = article.is_active;

    const executeAction = async () => {
        setLoading(true);
        try {
            await disableArticle(article.id, {
                is_active: !isCurrentlyActive, // Invierte el estado actual
                deactivation_reason: isCurrentlyActive ? reason : '',
            });
            toast.success(
                isCurrentlyActive
                    ? 'Artículo deshabilitado para la conferencia.'
                    : 'Artículo reactivado exitosamente.'
            );
            setConfirmOpen(false);
            onUpdated();
            onClose();
        } catch (err) {
            const errorMsg =
                err.response?.data?.detail ||
                err.response?.data?.error ||
                'No se pudo actualizar el estado del artículo.';
            toast.error(errorMsg);
        } finally {
            setLoading(false);
        }
    };

    const handleAction = async (e) => {
        e.preventDefault();
        // Si se va a deshabilitar, requerimos un motivo claro antes de confirmar
        if (isCurrentlyActive && !reason.trim()) {
            toast.error('Por favor indique el motivo de la deshabilitación.');
            return;
        }
        if (isCurrentlyActive) {
            setConfirmOpen(true);
            return;
        }
        await executeAction();
    };
    return (
        <>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl transition-all">
                <div className="mb-4">
                    <h3 className="text-lg font-bold text-gray-800">
                        {isCurrentlyActive ? 'Deshabilitar Artículo' : 'Reactivar Artículo'}
                    </h3>
                    <p className="text-sm text-gray-500 mt-1">
                        Artículo: <span className="font-semibold text-gray-700">{article.title}</span>
                    </p>
                </div>
                <form onSubmit={handleAction} className="flex flex-col gap-4">
                    {isCurrentlyActive ? (
                        <>
                            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                                <p className="flex items-center gap-1.5 font-semibold">
                                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span>Advertencia: acción irreversible</span>
                                </p>
                                <p className="mt-1">
                                    Al deshabilitar este artículo, se retirará permanentemente de las consultas y de la agenda de la conferencia.
                                </p>
                            </div>
                            <div>
                                <label className="mb-1 block text-sm font-medium text-gray-700">
                                    Motivo de deshabilitación <span className="text-red-500">*</span>
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    disabled={loading}
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    placeholder="Indique el motivo (ej. fuera de plazo, formato no válido, etc.)"
                                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                />
                            </div>
                        </>
                    ) : (
                        <p className="text-sm text-gray-600">
                            ¿Deseas habilitar nuevamente este artículo para que participe en la conferencia?
                        </p>
                    )}
                    <div className="mt-4 flex justify-end gap-3 border-t pt-4">
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={loading}
                            className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Cancelar
                        </button>
                        <LoadingButton
                            type="submit"
                            loading={loading}
                            loadingText="Procesando..."
                            variant={isCurrentlyActive ? 'danger' : 'success'}
                            size="md"
                        >
                            {isCurrentlyActive ? 'Deshabilitar Artículo' : 'Habilitar Artículo'}
                        </LoadingButton>
                    </div>
                </form>
            </div>
        </div>
        <ConfirmActionModal
            isOpen={confirmOpen}
            onClose={() => !loading && setConfirmOpen(false)}
            onConfirm={executeAction}
            variant="danger"
            title="Deshabilitar artículo"
            message={
                <>
                    Al deshabilitar este artículo, desaparecerá de las consultas, se retirará automáticamente de la agenda y{' '}
                    <strong>esta acción no se puede deshacer</strong>. ¿Estás seguro de que deseas continuar?
                </>
            }
            confirmText="Sí, deshabilitar artículo"
            loading={loading}
        />
        </>
    );
}