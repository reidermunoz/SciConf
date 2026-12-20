import { useEffect, useState, useCallback } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import toast from "react-hot-toast";
import { X, Eye, EyeOff } from "lucide-react";
import { createUser, getRoles } from "../../api/userApi";
import { userSchema } from "../../schemas/userSchema";
import useAuth, { ROLES } from "../../hooks/useAuth";
import LoadingButton from "../ui/LoadingButton";
import Tooltip from "../ui/Tooltip";

const EMPTY_VALUES = {
    first_name: "",
    last_name: "",
    username: "",
    email: "",
    password: "",
    phone: "",
    roles: [],
};

const inputClass =
    "h-10 w-full rounded-lg border px-3 text-sm text-slate-800 placeholder-slate-400 outline-none transition-colors focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 disabled:bg-slate-50 disabled:text-slate-500 disabled:cursor-not-allowed";

function Field({ label, htmlFor, error, children }) {
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={htmlFor} className="text-xs font-semibold text-slate-700">
                {label}
            </label>
            {children}
            {error && <p className="text-xs text-red-500">{error.message}</p>}
        </div>
    );
}

export default function CreateUserModal({ isOpen, onClose, onCreated }) {
    const { isAdmin, isCommittee, canManageUsers } = useAuth();
    const [roles, setRoles] = useState([]);
    const [showPassword, setShowPassword] = useState(false);

    const {
        register,
        handleSubmit,
        setError,
        control,
        setValue,
        reset,
        formState: { errors, isSubmitting },
    } = useForm({
        resolver: zodResolver(userSchema),
        defaultValues: EMPTY_VALUES,
    });

    const handleClose = useCallback(() => {
        if (isSubmitting) return;
        reset(EMPTY_VALUES);
        setShowPassword(false);
        onClose();
    }, [isSubmitting, reset, onClose]);

    useEffect(() => {
        if (!isOpen || !canManageUsers) return;
        let cancelled = false;
        getRoles()
            .then((response) => {
                if (!cancelled) setRoles(response.data);
            })
            .catch(() => {
                if (!cancelled) setRoles([]);
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, canManageUsers]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (event) => {
            if (event.key === "Escape" && !isSubmitting) {
                handleClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, isSubmitting, handleClose]);

    const watchedRoles = useWatch({ control, name: "roles" });
    const selectedRoles = watchedRoles || [];

    if (!isOpen) return null;

    const assignableRoles = isAdmin
        ? roles
        : isCommittee
        ? roles.filter((role) => role.name !== ROLES.ADMIN)
        : [];

    const toggleRole = (roleId) => {
        if (isSubmitting) return;
        const next = selectedRoles.includes(roleId)
            ? selectedRoles.filter((id) => id !== roleId)
            : [...selectedRoles, roleId];
        setValue("roles", next, { shouldValidate: true });
    };

    const onSubmit = handleSubmit(async (data) => {
        try {
            await createUser({
                ...data,
                roles: canManageUsers && data.roles?.length ? data.roles.map(Number) : [],
            });
            toast.success("Usuario creado exitosamente");
            reset(EMPTY_VALUES);
            setShowPassword(false);
            if (onCreated) onCreated();
            onClose();
        } catch (err) {
            const backendErrors = err.response?.data;
            if (backendErrors && typeof backendErrors === "object") {
                Object.entries(backendErrors).forEach(([field, messages]) => {
                    if (field in EMPTY_VALUES) {
                        setError(field, { message: [].concat(messages).join(" ") });
                    }
                });
            }
            const generalError =
                backendErrors?.detail ||
                backendErrors?.error ||
                "No se pudo crear el usuario";
            toast.error(generalError);
        }
    });

    const borderFor = (field) => (errors[field] ? "border-red-400" : "border-slate-300");
    const passwordToggleLabel = showPassword ? "Ocultar contraseña" : "Mostrar contraseña";

    return (
        <div
            onClick={handleClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-user-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-2xl shadow-xl border border-slate-200/80 w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
                {/* Cabecera del modal */}
                <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200/80">
                    <div>
                        <h3 id="create-user-modal-title" className="text-lg font-bold text-slate-900">
                            Crear usuario
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Registra un nuevo participante y asigna sus roles en la conferencia.
                        </p>
                    </div>
                    <Tooltip text="Cerrar" position="bottom" align="right">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={isSubmitting}
                            aria-label="Cerrar"
                            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <X className="w-5 h-5" aria-hidden="true" />
                        </button>
                    </Tooltip>
                </div>

                {/* Formulario */}
                <form onSubmit={onSubmit} noValidate className="flex flex-col min-h-0 flex-1">
                    <div className="p-6 overflow-y-auto">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <Field label="Nombre" htmlFor="create-first-name" error={errors.first_name}>
                                <input
                                    id="create-first-name"
                                    type="text"
                                    placeholder="ej: Juan"
                                    disabled={isSubmitting}
                                    className={`${inputClass} ${borderFor("first_name")}`}
                                    {...register("first_name")}
                                />
                            </Field>

                            <Field label="Apellido" htmlFor="create-last-name" error={errors.last_name}>
                                <input
                                    id="create-last-name"
                                    type="text"
                                    placeholder="ej: Pérez"
                                    disabled={isSubmitting}
                                    className={`${inputClass} ${borderFor("last_name")}`}
                                    {...register("last_name")}
                                />
                            </Field>

                            <Field label="Nombre de usuario" htmlFor="create-username" error={errors.username}>
                                <input
                                    id="create-username"
                                    type="text"
                                    placeholder="ej: jperez"
                                    disabled={isSubmitting}
                                    className={`${inputClass} ${borderFor("username")}`}
                                    {...register("username")}
                                />
                            </Field>

                            <Field label="Correo electrónico" htmlFor="create-email" error={errors.email}>
                                <input
                                    id="create-email"
                                    type="email"
                                    placeholder="ej: jperez@correo.com"
                                    disabled={isSubmitting}
                                    className={`${inputClass} ${borderFor("email")}`}
                                    {...register("email")}
                                />
                            </Field>

                            <Field label="Contraseña" htmlFor="create-password" error={errors.password}>
                                <div className="relative">
                                    <input
                                        id="create-password"
                                        type={showPassword ? "text" : "password"}
                                        placeholder="Mínimo 8 caracteres"
                                        disabled={isSubmitting}
                                        className={`${inputClass} ${borderFor("password")} pr-11`}
                                        {...register("password")}
                                    />
                                    <Tooltip
                                        text={passwordToggleLabel}
                                        position="top"
                                        align="right"
                                        className="absolute inset-y-0 right-0 flex items-center"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword((prev) => !prev)}
                                            disabled={isSubmitting}
                                            aria-label={passwordToggleLabel}
                                            className="flex h-full items-center px-3 text-slate-400 transition-colors hover:text-brand-600 focus:outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {showPassword ? (
                                                <EyeOff className="w-4 h-4" aria-hidden="true" />
                                            ) : (
                                                <Eye className="w-4 h-4" aria-hidden="true" />
                                            )}
                                        </button>
                                    </Tooltip>
                                </div>
                            </Field>

                            <Field label="Teléfono (opcional)" htmlFor="create-phone" error={errors.phone}>
                                <input
                                    id="create-phone"
                                    type="tel"
                                    placeholder="ej: +57 3001234567"
                                    disabled={isSubmitting}
                                    className={`${inputClass} ${borderFor("phone")}`}
                                    {...register("phone")}
                                />
                            </Field>

                            {/* Selector múltiple de roles */}
                            {canManageUsers && assignableRoles.length > 0 && (
                                <div className="flex flex-col gap-1.5 sm:col-span-2">
                                    <label className="text-xs font-semibold text-slate-700">
                                        Roles en el sistema{" "}
                                        <span className="text-xs font-normal text-slate-400">
                                            (si no seleccionas ninguno, será Autor por defecto)
                                        </span>
                                    </label>
                                    <div className="flex flex-wrap gap-3 rounded-lg border border-slate-300 p-3">
                                        {assignableRoles.map((role) => {
                                            const checked = selectedRoles.includes(role.id);
                                            return (
                                                <label
                                                    key={role.id}
                                                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                                                        checked
                                                            ? "border-brand-500 bg-brand-50 font-medium text-brand-700"
                                                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                                    } ${
                                                        isSubmitting
                                                            ? "cursor-not-allowed opacity-60"
                                                            : "cursor-pointer"
                                                    }`}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={checked}
                                                        disabled={isSubmitting}
                                                        onChange={() => toggleRole(role.id)}
                                                        className="size-4 rounded border-slate-300 text-brand-500 focus:ring-brand-500 disabled:cursor-not-allowed"
                                                    />
                                                    <span>{role.name}</span>
                                                </label>
                                            );
                                        })}
                                    </div>
                                    {errors.roles && (
                                        <p className="text-xs text-red-500">{errors.roles.message}</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Pie del modal */}
                    <div className="border-t border-slate-200/80 bg-slate-50/50 px-6 py-4 flex items-center justify-end gap-3">
                        <button
                            type="button"
                            onClick={handleClose}
                            disabled={isSubmitting}
                            className="h-9 px-4 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Cancelar
                        </button>
                        <LoadingButton
                            type="submit"
                            loading={isSubmitting}
                            loadingText="Creando..."
                            variant="primary"
                            size="sm"
                            className="px-4"
                        >
                            Crear usuario
                        </LoadingButton>
                    </div>
                </form>
            </div>
        </div>
    );
}
