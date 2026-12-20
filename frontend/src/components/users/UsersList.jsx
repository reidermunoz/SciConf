import { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { getUsers, getRoles, deleteUser, updateUser } from "../../api/userApi";
import { THEMATIC_LINES } from "../../api/articleApi";
import useAuth, { ROLES, updateAuthUser } from "../../hooks/useAuth";
import ConfirmActionModal from "../common/ConfirmActionModal";
import { TableSkeleton } from "../ui/Skeletons";
import UserAvatar from "../ui/UserAvatar";
import Tooltip from "../ui/Tooltip";
import LoadingButton from "../ui/LoadingButton";
import Pagination from "../ui/Pagination";

const USERS_PAGE_SIZE = 10;

export default function UserList({ refreshTrigger, onLoadingChange }) {
    const { user: currentUser, isAdmin, isCommittee, canManageUsers, canChangeRoles } = useAuth();
    const [users, setUsers] = useState([]);
    const [roles, setRoles] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [search, setSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [openRoleMenuUserId, setOpenRoleMenuUserId] = useState(null);
    const [roleMenuCoords, setRoleMenuCoords] = useState(null);
    const roleDropdownRef = useRef(null);
    const rolePortalRef = useRef(null);

    useEffect(() => {
        if (openRoleMenuUserId === null) return;

        const handleMouseDown = (event) => {
            const clickedInsideTrigger =
                roleDropdownRef.current && roleDropdownRef.current.contains(event.target);
            const clickedInsidePortal =
                rolePortalRef.current && rolePortalRef.current.contains(event.target);
            if (!clickedInsideTrigger && !clickedInsidePortal) {
                setOpenRoleMenuUserId(null);
            }
        };

        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setOpenRoleMenuUserId(null);
            }
        };

        const handleScrollOrResize = () => {
            setOpenRoleMenuUserId(null);
        };

        document.addEventListener("mousedown", handleMouseDown);
        document.addEventListener("keydown", handleKeyDown);
        window.addEventListener("scroll", handleScrollOrResize, true);
        window.addEventListener("resize", handleScrollOrResize);

        return () => {
            document.removeEventListener("mousedown", handleMouseDown);
            document.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("scroll", handleScrollOrResize, true);
            window.removeEventListener("resize", handleScrollOrResize);
        };
    }, [openRoleMenuUserId]);

    // Estado del modal de edición
    const [editingUser, setEditingUser] = useState(null);
    const [editForm, setEditForm] = useState({
        username: "",
        first_name: "",
        last_name: "",
        email: "",
        phone: "",
        institution: "",
        roles: [],
        expertise_lines: [],
        is_active: true,
    });

    const adminRoleId = roles.find((r) => r.name === ROLES.ADMIN)?.id;
    const isTargetAdmin = (targetUser) =>
        Boolean(
            targetUser?.roles_detail?.some((r) => r.name === ROLES.ADMIN) ||
            (adminRoleId && (targetUser?.roles || []).includes(adminRoleId))
        );
    const hasExistingAdmin = users.some((u) => isTargetAdmin(u));
    const canModifyTarget = (targetUser) =>
        isAdmin || (canManageUsers && !isTargetAdmin(targetUser));
    const getAssignableRolesForTarget = (targetUser) => {
        if (!isAdmin && !isCommittee) return [];
        // Solo puede existir un Administrador del Sistema:
        // nunca permitir asignar el rol Admin a otro usuario cuando ya existe un Admin.
        const targetAlreadyAdmin = isTargetAdmin(targetUser);
        if (isAdmin && (targetAlreadyAdmin || !hasExistingAdmin)) {
            return roles;
        }
        return roles.filter((r) => r.name !== ROLES.ADMIN);
    };

    const [saving, setSaving] = useState(false);
    const [pendingUserAction, setPendingUserAction] = useState(null);
    const [confirmingUserAction, setConfirmingUserAction] = useState(false);

    const fetchData = useCallback(async (isManual = false) => {
        setLoading(true);
        if (onLoadingChange) onLoadingChange(true);
        setError(false);
        try {
            const [usersResponse, rolesResponse] = await Promise.all([getUsers(), getRoles()]);
            setUsers(usersResponse.data);
            setRoles(rolesResponse.data);
            if (isManual) {
                toast.success("Lista de usuarios actualizada");
            }
        } catch {
            setError(true);
            if (isManual) {
                toast.error("Error al actualizar la lista de usuarios");
            }
        } finally {
            setLoading(false);
            if (onLoadingChange) onLoadingChange(false);
        }
    }, [onLoadingChange]);

    useEffect(() => {
        const isManual =
            typeof refreshTrigger === "object"
                ? Boolean(refreshTrigger?.isManual && refreshTrigger?.count > 0)
                : Boolean(refreshTrigger && refreshTrigger > 0);
        fetchData(isManual);
    }, [fetchData, refreshTrigger]);

    const userRoleNames = (userRoleIds = []) =>
        roles.filter((role) => userRoleIds.includes(role.id)).map((role) => role.name);

    // Filtros locales en la tabla
    const filteredUsers = users.filter((u) => {
        const text = search.toLowerCase();
        const matchesText =
            u.username.toLowerCase().includes(text) ||
            u.email.toLowerCase().includes(text) ||
            (u.first_name && u.first_name.toLowerCase().includes(text)) ||
            (u.last_name && u.last_name.toLowerCase().includes(text));
        const userRoles = u.roles || [];
        const matchesRole =
            roleFilter === ""
                ? true
                : roleFilter === "none"
                ? userRoles.length === 0
                : userRoles.includes(Number(roleFilter));
        const matchesStatus =
            statusFilter === "all" ||
            (statusFilter === "active" && u.is_active) ||
            (statusFilter === "inactive" && !u.is_active);
        return matchesText && matchesRole && matchesStatus;
    });

    const totalPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedUsers = filteredUsers.slice(
        (safePage - 1) * USERS_PAGE_SIZE,
        safePage * USERS_PAGE_SIZE
    );

    useEffect(() => {
        setCurrentPage(1);
    }, [search, roleFilter, statusFilter]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    // Solicitar confirmación para eliminar o desactivar usuario (solo Admin o Comité)
    const handleDelete = (targetUser) => {
        if (targetUser.id === currentUser?.id) {
            toast.error("No puedes eliminar tu propia cuenta en uso.");
            return;
        }
        if ((targetUser.pending_reviews_count || 0) > 0) {
            toast.error("Este usuario tiene evaluaciones pendientes. Reasigna sus revisiones antes de eliminar o desactivar la cuenta.");
            return;
        }
        const hasHistory = (targetUser.completed_reviews_count || 0) > 0;
        setPendingUserAction({
            type: hasHistory ? "deactivate" : "delete",
            targetUser,
        });
    };

    // Solicitar confirmación para habilitar / deshabilitar usuario (solo Admin o Comité)
    const handleToggleActive = (targetUser) => {
        if (targetUser.id === currentUser?.id) {
            toast.error("No puedes deshabilitar tu propia cuenta.");
            return;
        }
        const newStatus = !targetUser.is_active;
        if (!newStatus && (targetUser.pending_reviews_count || 0) > 0) {
            toast.error("Este usuario tiene evaluaciones pendientes. Reasigna sus revisiones antes de desactivar su cuenta.");
            return;
        }
        setPendingUserAction({
            type: newStatus ? "activate" : "deactivate",
            targetUser,
        });
    };

    // Ejecutar acción confirmada en ConfirmActionModal
    const executeUserAction = async () => {
        if (!pendingUserAction) return;
        const { type, targetUser } = pendingUserAction;
        setConfirmingUserAction(true);
        try {
            if (type === "delete") {
                const res = await deleteUser(targetUser.id);
                if (res.data?.deactivated) {
                    setUsers((current) =>
                        current.map((u) => (u.id === targetUser.id ? { ...u, is_active: false } : u))
                    );
                    toast.success(res.data?.message || "Cuenta desactivada para conservar el historial académico.");
                } else {
                    setUsers((current) => current.filter((u) => u.id !== targetUser.id));
                    toast.success("Usuario eliminado definitivamente");
                }
            } else {
                const newStatus = type === "activate";
                await updateUser(targetUser.id, { is_active: newStatus });
                setUsers((current) =>
                    current.map((u) => (u.id === targetUser.id ? { ...u, is_active: newStatus } : u))
                );
                toast.success(`Cuenta ${newStatus ? "habilitada" : "desactivada"} exitosamente`);
            }
            setPendingUserAction(null);
        } catch (err) {
            toast.error(err.response?.data?.error || "No se pudo completar la acción sobre el usuario");
        } finally {
            setConfirmingUserAction(false);
        }
    };

    const userConfirmConfig = (() => {
        if (!pendingUserAction) return null;
        const { type, targetUser } = pendingUserAction;
        const hasHistory = (targetUser.completed_reviews_count || 0) > 0;

        if (type === "activate") {
            return {
                variant: "warning",
                title: "Habilitar cuenta de usuario",
                message: `¿Deseas habilitar nuevamente la cuenta de "@${targetUser.username}" para permitirle iniciar sesión?`,
                confirmText: "Habilitar cuenta",
            };
        }
        if (type === "deactivate") {
            return {
                variant: "danger",
                title: "Desactivar cuenta de usuario",
                message: hasHistory ? (
                    <>
                        Este usuario participó en evaluaciones anteriores, por lo que su cuenta solo será{' '}
                        <strong>desactivada</strong> para conservar el historial académico. ¿Deseas desactivar este usuario?
                    </>
                ) : (
                    <>
                        ¿Deseas desactivar la cuenta de <strong>@{targetUser.username}</strong>? El usuario no podrá iniciar sesión hasta ser habilitado nuevamente.
                    </>
                ),
                confirmText: "Desactivar cuenta",
            };
        }
        return {
            variant: "danger",
            title: "Eliminar cuenta definitivamente",
            message: (
                <>
                    Esta acción eliminará permanentemente la cuenta del usuario y{' '}
                    <strong>no se puede deshacer</strong>. ¿Estás seguro de eliminarla?
                </>
            ),
            confirmText: "Eliminar definitivamente",
        };
    })();

    // Activar o desactivar un rol de un usuario desde la tabla (Admin o Comité según jerarquía)
    const handleToggleTableRole = async (targetUser, roleId) => {
        if (!canModifyTarget(targetUser)) {
            toast.error("No tienes permiso para modificar los roles de un Administrador.");
            return;
        }
        if (roleId === adminRoleId) {
            if (isTargetAdmin(targetUser)) {
                toast.error("El único Administrador del Sistema no puede quitarse su propio rol de administrador.");
                return;
            }
            if (hasExistingAdmin) {
                toast.error("Solo puede existir un Administrador del Sistema.");
                return;
            }
        }
        const currentRoleIds = targetUser.roles || [];
        const nextRoleIds = currentRoleIds.includes(roleId)
            ? currentRoleIds.filter((id) => id !== roleId)
            : [...currentRoleIds, roleId];
        try {
            const response = await updateUser(targetUser.id, { roles: nextRoleIds });
            setUsers((current) =>
                current.map((u) => (u.id === targetUser.id ? { ...u, ...response.data } : u))
            );
            if (targetUser.id === currentUser?.id) {
                updateAuthUser({
                    ...currentUser,
                    roles: (response.data.roles_detail || []).map((r) => r.name),
                });
            }
            toast.success("Roles actualizados exitosamente");
        } catch (err) {
            toast.error(err.response?.data?.error || "Error al actualizar los roles");
        }
    };

    // Abrir modal de edición
    const handleOpenEdit = (targetUser) => {
        if (!canModifyTarget(targetUser)) {
            toast.error("No tienes permiso para editar a un Administrador del Sistema.");
            return;
        }
        setEditingUser(targetUser);
        setEditForm({
            username: targetUser.username || "",
            first_name: targetUser.first_name || "",
            last_name: targetUser.last_name || "",
            email: targetUser.email || "",
            phone: targetUser.phone || "",
            institution: targetUser.institution || "",
            roles: targetUser.roles || [],
            expertise_lines: Array.isArray(targetUser.expertise_lines) ? targetUser.expertise_lines : [],
            is_active: targetUser.is_active ?? true,
        });
    };

    const handleToggleEditRole = (roleId) => {
        if (roleId === adminRoleId) {
            if (editingUser && isTargetAdmin(editingUser)) {
                toast.error("El único Administrador del Sistema no puede perder su rol de administrador.");
                return;
            }
            if (hasExistingAdmin) {
                toast.error("Solo puede existir un Administrador del Sistema.");
                return;
            }
        }
        setEditForm((prev) => ({
            ...prev,
            roles: prev.roles.includes(roleId)
                ? prev.roles.filter((id) => id !== roleId)
                : [...prev.roles, roleId],
        }));
    };

    // Guardar cambios del modal de edición
    const handleSaveEdit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const payload = {
                username: editForm.username,
                first_name: editForm.first_name,
                last_name: editForm.last_name,
                email: editForm.email,
                phone: editForm.phone,
                institution: editForm.institution,
                expertise_lines: editForm.expertise_lines || [],
            };

            // Permitir modificar is_active solo si tiene permiso y no es su propia cuenta
            if (canManageUsers && editingUser.id !== currentUser?.id) {
                payload.is_active = editForm.is_active;
            }
            
            // Admin o Comité pueden cambiar roles según jerarquía
            if (canChangeRoles && canModifyTarget(editingUser)) {
                payload.roles = editForm.roles;
            }
            const response = await updateUser(editingUser.id, payload);
            setUsers((current) =>
                current.map((u) => (u.id === editingUser.id ? { ...u, ...response.data } : u))
            );
            if (editingUser.id === currentUser?.id) {
                updateAuthUser({
                    ...currentUser,
                    username: response.data.username,
                    first_name: response.data.first_name,
                    last_name: response.data.last_name,
                    email: response.data.email,
                    phone: response.data.phone,
                    institution: response.data.institution,
                    roles: (response.data.roles_detail || []).map((r) => r.name),
                });
            }
            toast.success("Usuario actualizado correctamente");
            setEditingUser(null);
        } catch (err) {
            const data = err.response?.data;
            const detailMsg = data?.error || (data && typeof data === "object" ? Object.values(data).flat().join(" ") : null);
            toast.error(detailMsg || "Error al actualizar los datos del usuario");
        } finally {
            setSaving(false);
        }
    };
    
    return (
        <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm">
            {/* Filtros */}
            <div className="flex flex-col gap-3 rounded-t-2xl border-b border-slate-200 bg-slate-50/40 p-4 md:flex-row">
                <input
                    type="search"
                    placeholder="Buscar por nombre, usuario o correo..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500"
                />
                <select
                    value={roleFilter}
                    onChange={(e) => setRoleFilter(e.target.value)}
                    className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500 md:w-52"
                >
                    <option value="">Todos los roles</option>
                    {roles.map((role) => (
                        <option key={role.id} value={role.id}>
                            {role.name}
                        </option>
                    ))}
                    <option value="none">Sin rol</option>
                </select>
                <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand-500 md:w-44"
                >
                    <option value="all">Todos los estados</option>
                    <option value="active">Solo Activos</option>
                    <option value="inactive">Solo Inactivos</option>
                </select>
            </div>
            {error && (
                <p className="p-6 text-center text-red-500">
                    No se pudieron cargar los usuarios. Verifica que el backend esté encendido o vuelve a iniciar sesión.
                </p>
            )}
            {!error && (
                <div className="overflow-x-auto overflow-y-visible rounded-b-2xl">
                    <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50/90 text-xs font-semibold uppercase tracking-wider text-slate-600">
                            <tr>
                                <th className="px-4 py-3.5 font-semibold">Usuario</th>
                                <th className="px-4 py-3.5 font-semibold">Correo</th>
                                <th className="px-4 py-3.5 font-semibold">Teléfono</th>
                                <th className="px-4 py-3.5 font-semibold">Roles</th>
                                <th className="px-4 py-3.5 font-semibold">Estado</th>
                                {canManageUsers && (
                                    <th className="px-4 py-3.5 text-right font-semibold">Acciones</th>
                                )}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 transition-opacity duration-200">
                            {loading ? (
                                <TableSkeleton
                                    rows={5}
                                    variant="users"
                                    showActions={canManageUsers}
                                />
                            ) : (
                                paginatedUsers.map((u) => (
                                <tr key={u.id} className="transition-colors hover:bg-slate-50/80">
                                    <td className="px-4 py-3">
                                        <div className="flex items-center gap-3">
                                            <UserAvatar
                                                user={
                                                    u.id === currentUser?.id
                                                        ? { ...u, avatar: u.avatar || currentUser?.avatar }
                                                        : u
                                                }
                                                name={u.username}
                                                size="md"
                                                variant="brand"
                                            />
                                            <div>
                                                <span className="font-medium text-gray-800">{u.username}</span>
                                                {(u.first_name || u.last_name) && (
                                                    <p className="text-xs text-gray-400">
                                                        {u.first_name} {u.last_name}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3 text-gray-600">{u.email}</td>
                                    <td className="px-4 py-3 text-gray-600">{u.phone || "—"}</td>
                                    {/* Columna Roles */}
                                    <td className="px-4 py-3">
                                        {(() => {
                                            const names = userRoleNames(u.roles || []);
                                            const isOpen = openRoleMenuUserId === u.id;
                                            return (
                                                <div
                                                    ref={isOpen ? roleDropdownRef : null}
                                                    className="relative"
                                                >
                                                    <div className="flex flex-wrap items-center gap-1">
                                                        {names.length > 0 ? (
                                                            names.map((name) => (
                                                                <span
                                                                    key={name}
                                                                    className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 border border-brand-200"
                                                                >
                                                                    {name}
                                                                </span>
                                                            ))
                                                        ) : (
                                                            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500">
                                                                Sin rol
                                                            </span>
                                                        )}
                                                        {canChangeRoles && canModifyTarget(u) && (
                                                            <Tooltip text="Asignar roles" position="top" align="center">
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        if (isOpen) {
                                                                            setOpenRoleMenuUserId(null);
                                                                            return;
                                                                        }
                                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                                        const openUpward = window.innerHeight - rect.bottom < 180;
                                                                        setRoleMenuCoords({
                                                                            top: openUpward ? rect.top - 6 : rect.bottom + 6,
                                                                            left: Math.min(rect.left, window.innerWidth - 240),
                                                                            openUpward,
                                                                        });
                                                                        setOpenRoleMenuUserId(u.id);
                                                                    }}
                                                                    className="rounded-md border border-gray-300 bg-white px-2 py-0.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
                                                                >
                                                                    {isOpen ? "Cerrar" : "▾"}
                                                                </button>
                                                            </Tooltip>
                                                        )}
                                                    </div>
                                                    {canChangeRoles &&
                                                        canModifyTarget(u) &&
                                                        isOpen &&
                                                        roleMenuCoords &&
                                                        typeof document !== "undefined" &&
                                                        createPortal(
                                                            <div
                                                                ref={rolePortalRef}
                                                                style={{
                                                                    position: "fixed",
                                                                    top: `${roleMenuCoords.top}px`,
                                                                    left: `${roleMenuCoords.left}px`,
                                                                    transform: roleMenuCoords.openUpward
                                                                        ? "translateY(-100%)"
                                                                        : "none",
                                                                }}
                                                                className="z-[9990] w-56 rounded-xl border border-gray-200 bg-white p-2 shadow-lg"
                                                            >
                                                                <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                                                                    Asignar roles
                                                                </p>
                                                                <div className="flex flex-col gap-1">
                                                                    {getAssignableRolesForTarget(u).map((r) => {
                                                                        const checked = (u.roles || []).includes(r.id);
                                                                        const isLockedAdminRole = r.id === adminRoleId && isTargetAdmin(u);
                                                                        return (
                                                                            <label
                                                                                key={r.id}
                                                                                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-gray-700 ${
                                                                                    isLockedAdminRole
                                                                                        ? "cursor-not-allowed opacity-60"
                                                                                        : "cursor-pointer hover:bg-gray-50"
                                                                                }`}
                                                                            >
                                                                                <input
                                                                                    type="checkbox"
                                                                                    checked={checked}
                                                                                    disabled={isLockedAdminRole}
                                                                                    onChange={() => handleToggleTableRole(u, r.id)}
                                                                                    className="size-3.5 rounded border-gray-300 text-brand-500 focus:ring-brand-500 disabled:cursor-not-allowed"
                                                                                />
                                                                                <span>{r.name}</span>
                                                                            </label>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>,
                                                            document.body
                                                        )}
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    {/* Columna Estado */}
                                    <td className="px-4 py-3">
                                        {(() => {
                                            const allowed = canModifyTarget(u);
                                            const isSelf = u.id === currentUser?.id;
                                            const isDisabled = !canManageUsers || isSelf || !allowed;
                                            const tooltipText = isSelf
                                                ? "No puedes desactivar tu propia cuenta"
                                                : !allowed || !canManageUsers
                                                ? "No puedes desactivar a un Administrador del Sistema"
                                                : u.is_active
                                                ? "Desactivar usuario"
                                                : "Activar usuario";

                                            return (
                                                <Tooltip
                                                    text={tooltipText}
                                                    position="top"
                                                    align="center"
                                                >
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={u.is_active}
                                                        aria-label={u.is_active ? "Desactivar usuario" : "Activar usuario"}
                                                        onClick={() => handleToggleActive(u)}
                                                        disabled={isDisabled}
                                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 focus:outline-none ${
                                                            u.is_active ? "bg-emerald-500" : "bg-orange-500"
                                                        } ${
                                                            isDisabled
                                                                ? "opacity-50 cursor-not-allowed"
                                                                : "cursor-pointer"
                                                        }`}
                                                    >
                                                        <span
                                                            aria-hidden="true"
                                                            className={`pointer-events-none absolute left-1.5 flex items-center justify-center text-white transition-opacity duration-200 ${
                                                                u.is_active ? "opacity-100" : "opacity-0"
                                                            }`}
                                                        >
                                                            <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                <path d="M20 6 9 17l-5-5" />
                                                            </svg>
                                                        </span>
                                                        <span
                                                            aria-hidden="true"
                                                            className={`pointer-events-none absolute right-1.5 flex items-center justify-center text-white transition-opacity duration-200 ${
                                                                !u.is_active ? "opacity-100" : "opacity-0"
                                                            }`}
                                                        >
                                                            <svg className="size-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                <path d="M18 6 6 18" />
                                                                <path d="m6 6 12 12" />
                                                            </svg>
                                                        </span>
                                                        <span
                                                            className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                                                                u.is_active ? "translate-x-6" : "translate-x-1"
                                                            }`}
                                                        />
                                                    </button>
                                                </Tooltip>
                                            );
                                        })()}
                                    </td>
                                    {/* Acciones: Editar y Eliminar (Admin o Comité con jerarquía) */}
                                    {canManageUsers && (
                                        <td className="px-4 py-3 text-right">
                                            {(() => {
                                                const allowed = canModifyTarget(u);
                                                const isSelf = u.id === currentUser?.id;
                                                return (
                                                    <div className="flex items-center justify-end gap-2">
                                                        <Tooltip
                                                            text={!allowed ? "No puedes editar a un Administrador del Sistema" : "Editar usuario"}
                                                            position="top"
                                                            align="right"
                                                        >
                                                            <button
                                                                onClick={() => handleOpenEdit(u)}
                                                                disabled={!allowed}
                                                                aria-label="Editar usuario"
                                                                className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors ${
                                                                    !allowed
                                                                        ? "bg-slate-100/80 text-slate-300 border-slate-200/70 cursor-not-allowed"
                                                                        : "bg-blue-50/80 text-blue-600 border-blue-200/70 hover:bg-blue-100 hover:border-blue-300 cursor-pointer"
                                                                }`}
                                                            >
                                                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                                    <path d="M12 20h9" />
                                                                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                                                </svg>
                                                            </button>
                                                        </Tooltip>
                                                        <Tooltip
                                                            text={
                                                                isSelf
                                                                    ? "No puedes eliminar tu propia cuenta"
                                                                    : !allowed
                                                                    ? "No puedes eliminar a un Administrador del Sistema"
                                                                    : "Eliminar usuario"
                                                            }
                                                            position="top"
                                                            align="right"
                                                        >
                                                            <button
                                                                onClick={() => handleDelete(u)}
                                                                disabled={isSelf || !allowed}
                                                                aria-label="Eliminar usuario"
                                                                className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors ${
                                                                    isSelf || !allowed
                                                                        ? "bg-slate-100/80 text-slate-300 border-slate-200/70 cursor-not-allowed"
                                                                        : "bg-red-50/80 text-red-600 border-red-200/70 hover:bg-red-100 hover:border-red-300 cursor-pointer"
                                                                }`}
                                                            >
                                                                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                                    <path d="M3 6h18" />
                                                                    <path d="M8 6V4h8v2" />
                                                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                                                    <path d="M10 11v6M14 11v6" />
                                                                </svg>
                                                            </button>
                                                        </Tooltip>
                                                    </div>
                                                );
                                            })()}
                                        </td>
                                    )}
                                </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                    {!loading && filteredUsers.length === 0 && (
                        <p className="p-6 text-center text-gray-500">
                            No hay usuarios que coincidan con la búsqueda.
                        </p>
                    )}
                </div>
            )}
            {!loading && !error && (
                <Pagination
                    currentPage={safePage}
                    totalItems={filteredUsers.length}
                    totalUnfiltered={users.length}
                    pageSize={USERS_PAGE_SIZE}
                    onPageChange={setCurrentPage}
                    itemLabel="usuarios"
                />
            )}
            {/* Modal de Edición de Usuario (Admin y Comité) */}
            {editingUser && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/50 p-4">
                    <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150">
                        <div className="mb-4 flex items-center justify-between border-b border-gray-100 pb-3">
                            <div className="flex items-center gap-3">
                                <UserAvatar
                                    user={
                                        editingUser.id === currentUser?.id
                                            ? { ...editingUser, avatar: editingUser.avatar || currentUser?.avatar }
                                            : editingUser
                                    }
                                    name={editingUser.username}
                                    size="md"
                                    variant="brand"
                                />
                                <div>
                                    <h3 className="text-lg font-bold text-gray-800">
                                        Editar Usuario
                                    </h3>
                                    <p className="text-xs text-gray-500">
                                        @{editingUser.username}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !saving && setEditingUser(null)}
                                disabled={saving}
                                aria-label="Cerrar modal"
                                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleSaveEdit} className="flex flex-col gap-3.5">
                            <div>
                                <label className="mb-1 block text-xs font-medium text-gray-700">Nombre de usuario</label>
                                <input
                                    type="text"
                                    value={editForm.username}
                                    disabled={saving}
                                    onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                                    required
                                    className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-gray-700">Nombre</label>
                                    <input
                                        type="text"
                                        value={editForm.first_name}
                                        disabled={saving}
                                        onChange={(e) => setEditForm({ ...editForm, first_name: e.target.value })}
                                        className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-gray-700">Apellido</label>
                                    <input
                                        type="text"
                                        value={editForm.last_name}
                                        disabled={saving}
                                        onChange={(e) => setEditForm({ ...editForm, last_name: e.target.value })}
                                        className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-medium text-gray-700">Correo Electrónico</label>
                                <input
                                    type="email"
                                    value={editForm.email}
                                    disabled={saving}
                                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                                    required
                                    className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-gray-700">Teléfono</label>
                                    <input
                                        type="tel"
                                        value={editForm.phone}
                                        disabled={saving}
                                        onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                                        placeholder="+57 300 123 4567"
                                        className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block text-xs font-medium text-gray-700">Institución</label>
                                    <input
                                        type="text"
                                        value={editForm.institution}
                                        disabled={saving}
                                        onChange={(e) => setEditForm({ ...editForm, institution: e.target.value })}
                                        placeholder="Ej. Universidad"
                                        className="h-10 w-full rounded-lg border border-gray-300 px-3 text-sm outline-none focus:border-brand-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
                                    />
                                </div>
                            </div>
                            {/* Admin o Comité pueden cambiar los roles en el modal (Comité solo Autor o Comité) */}
                            {canChangeRoles && canModifyTarget(editingUser) && (
                                <div>
                                    <label className="mb-1.5 block text-xs font-medium text-gray-700">Roles en el sistema</label>
                                    <div className="flex flex-col gap-2 rounded-lg border border-gray-300 p-3">
                                        {getAssignableRolesForTarget(editingUser).map((r) => {
                                            const checked = editForm.roles.includes(r.id);
                                            const isLockedAdminRole = r.id === adminRoleId && isTargetAdmin(editingUser);
                                            return (
                                                <label
                                                    key={r.id}
                                                    className={`flex items-center gap-2 text-sm text-gray-700 ${
                                                        saving || isLockedAdminRole
                                                            ? "cursor-not-allowed opacity-60"
                                                            : "cursor-pointer"
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        disabled={saving || isLockedAdminRole}
                                                        onChange={() => handleToggleEditRole(r.id)}
                                                        className="size-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 disabled:cursor-not-allowed"
                                                    />
                                                    <span>{r.name}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            {/* Líneas temáticas de experticia si el usuario tiene rol Comité Científico */}
                            {(() => {
                                const committeeRoleId = roles.find(
                                    (r) => r.name === ROLES.COMMITTEE || r.name === "Miembro del Comité Científico"
                                )?.id;
                                const hasCommitteeInEdit = committeeRoleId && editForm.roles.includes(committeeRoleId);
                                if (!hasCommitteeInEdit) return null;
                                return (
                                    <div>
                                        <label className="mb-1.5 block text-xs font-medium text-gray-700">
                                            Líneas temáticas de experticia (Comité)
                                        </label>
                                        <div className="flex flex-wrap gap-1.5 rounded-lg border border-gray-300 p-2.5">
                                            {THEMATIC_LINES.map((line) => {
                                                const active = (editForm.expertise_lines || []).includes(line);
                                                return (
                                                    <button
                                                        key={line}
                                                        type="button"
                                                        disabled={saving}
                                                        onClick={() =>
                                                            setEditForm((prev) => ({
                                                                ...prev,
                                                                expertise_lines: active
                                                                    ? (prev.expertise_lines || []).filter((l) => l !== line)
                                                                    : [...(prev.expertise_lines || []), line],
                                                            }))
                                                        }
                                                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                                                            active
                                                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                                                : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                                                        }`}
                                                    >
                                                        {active ? "✓ " : ""}{line}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                            {/* Estado activo / inactivo en el modal si no es la propia cuenta */}
                            {canManageUsers && editingUser.id !== currentUser?.id && (
                                <div className="flex items-center gap-2.5 rounded-lg border border-gray-200 bg-gray-50 p-3">
                                    <input
                                        id="edit-is-active"
                                        type="checkbox"
                                        checked={editForm.is_active}
                                        disabled={saving}
                                        onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                                        className="size-4 rounded border-gray-300 text-brand-500 focus:ring-brand-500 disabled:cursor-not-allowed"
                                    />
                                    <label htmlFor="edit-is-active" className="cursor-pointer text-xs font-medium text-gray-700">
                                        Cuenta activa (permite al usuario iniciar sesión en el sistema)
                                    </label>
                                </div>
                            )}
                            <div className="mt-3 flex justify-end gap-2 border-t border-gray-100 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setEditingUser(null)}
                                    disabled={saving}
                                    className="h-10 rounded-lg border border-gray-300 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    Cancelar
                                </button>
                                <LoadingButton
                                    type="submit"
                                    loading={saving}
                                    loadingText="Guardando..."
                                    variant="primary"
                                    size="md"
                                >
                                    Guardar cambios
                                </LoadingButton>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <ConfirmActionModal
                isOpen={Boolean(pendingUserAction)}
                onClose={() => !confirmingUserAction && setPendingUserAction(null)}
                onConfirm={executeUserAction}
                variant={userConfirmConfig?.variant || "danger"}
                title={userConfirmConfig?.title}
                message={userConfirmConfig?.message}
                confirmText={userConfirmConfig?.confirmText}
                loading={confirmingUserAction}
            />
        </div>
    );
}
