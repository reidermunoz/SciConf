import { useState } from "react";
import { RefreshCw, UserPlus } from "lucide-react";
import ListUsers from "../../components/users/UsersList";
import CreateUserModal from "../../components/users/CreateUserModal";
import useAuth from "../../hooks/useAuth";
import Tooltip from "../../components/ui/Tooltip";

export default function Users() {
    const { canManageUsers } = useAuth();
    const [refreshTrigger, setRefreshTrigger] = useState({ count: 0, isManual: false });
    const [loading, setLoading] = useState(false);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

    const handleManualRefresh = () => {
        setRefreshTrigger((prev) => ({ count: prev.count + 1, isManual: true }));
    };

    const handleUserCreated = () => {
        setRefreshTrigger((prev) => ({ count: prev.count + 1, isManual: false }));
    };

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <h2 className="text-2xl font-bold text-gray-800">Usuarios</h2>
                    <p className="text-sm text-gray-500">
                        Directorio de administradores, miembros del comité científico y autores.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <Tooltip
                        text="Actualizar datos desde la base de datos"
                        position="bottom"
                        align={canManageUsers ? "center" : "right"}
                    >
                        <button
                            type="button"
                            onClick={handleManualRefresh}
                            disabled={loading}
                            className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-xs font-medium leading-none whitespace-nowrap text-slate-700 shadow-xs transition-all duration-150 cursor-pointer hover:bg-slate-50 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            <RefreshCw
                                className={`w-4 h-4 shrink-0 ${loading ? "animate-spin text-brand-600" : ""}`}
                                aria-hidden="true"
                            />
                            <span>Actualizar</span>
                        </button>
                    </Tooltip>
                    {/* Solo Administradores y Miembros del Comité pueden ver el botón de crear */}
                    {canManageUsers && (
                        <button
                            type="button"
                            onClick={() => setIsCreateModalOpen(true)}
                            className="h-9 px-3.5 inline-flex items-center justify-center gap-2 rounded-xl border border-blue-600 bg-blue-600 text-xs font-medium leading-none whitespace-nowrap text-white shadow-xs transition-all duration-150 cursor-pointer hover:bg-blue-700 active:scale-[0.99]"
                        >
                            <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Crear usuario</span>
                        </button>
                    )}
                </div>
            </div>
            <ListUsers refreshTrigger={refreshTrigger} onLoadingChange={setLoading} />
            {canManageUsers && (
                <CreateUserModal
                    isOpen={isCreateModalOpen}
                    onClose={() => setIsCreateModalOpen(false)}
                    onCreated={handleUserCreated}
                />
            )}
        </div>
    );
}
