from rest_framework.permissions import BasePermission

ADMIN = 'Administrador del Sistema'
COMMITTEE = 'Miembro Comité Científico'
COMMITTEE_ROLES = (COMMITTEE, 'Miembro del Comité Científico')

ACTIVE_ROLE_ADMIN = 'ADMIN'
ACTIVE_ROLE_COMMITTEE = 'COMMITTEE'
ACTIVE_ROLE_AUTHOR = 'AUTHOR'

ADMIN_ROLE_ALIASES = {ADMIN, 'ADMINISTRADOR', 'ADMIN'}
COMMITTEE_ROLE_ALIASES = {
    COMMITTEE,
    'Miembro del Comité Científico',
    'COMITE_CIENTIFICO',
    'COMITE',
    'COMITÉ CIENTÍFICO',
    'COMMITTEE',
}
AUTHOR_ROLE_ALIASES = {'Autor', 'AUTOR', 'AUTHOR'}


def get_role_names(user):
    """Devuelve la lista de nombres de roles del usuario."""
    if not user or not user.is_authenticated:
        return []
    return [role.name for role in user.roles.all()]


def has_role(user, *role_names):
    """Verifica si el usuario posee al menos uno de los roles indicados."""
    if not user or not user.is_authenticated:
        return False
    return bool(set(get_role_names(user)).intersection(role_names))


def get_requested_role(request):
    """Extrae el rol activo solicitado desde query params o cabecera X-Active-Role."""
    if not request:
        return None
    query_params = getattr(request, 'query_params', None) or getattr(request, 'GET', {})
    headers = getattr(request, 'headers', {})
    return (
        query_params.get('active_role')
        or query_params.get('role')
        or headers.get('X-Active-Role')
    )


def resolve_active_role(user, requested_role=None):
    """
    Resuelve el rol activo efectivo del usuario validándolo siempre contra los
    roles reales asignados en base de datos para impedir escalamiento de privilegios.
    Retorna 'ADMIN', 'COMMITTEE' o 'AUTHOR' (o None si no está autenticado).
    """
    if not user or not user.is_authenticated:
        return None

    user_role_names = set(get_role_names(user))
    has_admin = bool(user_role_names.intersection(ADMIN_ROLE_ALIASES))
    has_committee = bool(user_role_names.intersection(COMMITTEE_ROLE_ALIASES))
    has_author = bool(user_role_names.intersection(AUTHOR_ROLE_ALIASES))

    req_clean = (requested_role or '').strip()
    if req_clean:
        req_upper = req_clean.upper()
        if (req_clean in AUTHOR_ROLE_ALIASES or req_upper in {'AUTOR', 'AUTHOR'}) and (
            has_author or not (has_admin or has_committee)
        ):
            return ACTIVE_ROLE_AUTHOR
        if (req_clean in ADMIN_ROLE_ALIASES or req_upper in {'ADMINISTRADOR', 'ADMIN'}) and has_admin:
            return ACTIVE_ROLE_ADMIN
        if (
            req_clean in COMMITTEE_ROLE_ALIASES
            or req_upper in {'COMITE_CIENTIFICO', 'COMITE', 'COMMITTEE', 'COMITÉ CIENTÍFICO'}
        ) and has_committee:
            return ACTIVE_ROLE_COMMITTEE

    if has_admin:
        return ACTIVE_ROLE_ADMIN
    if has_committee:
        return ACTIVE_ROLE_COMMITTEE
    return ACTIVE_ROLE_AUTHOR


def resolve_request_active_role(request):
    """Atajo para resolver el rol activo a partir de una petición DRF/Django."""
    if not request or not getattr(request, 'user', None) or not request.user.is_authenticated:
        return None
    return resolve_active_role(request.user, requested_role=get_requested_role(request))

class IsAdminUser(BasePermission):
    """Solo el administrador del sistema (según el rol activo de la sesión)."""
    def has_permission(self, request, view):
        return resolve_request_active_role(request) == ACTIVE_ROLE_ADMIN


class IsAdminOrCommittee(BasePermission):
    """Administrador o Miembro del comité científico (según el rol activo de la sesión)."""
    def has_permission(self, request, view):
        return resolve_request_active_role(request) in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE)


class CanCreateUser(BasePermission):
    """
    Permite crear usuarios:
    - Usuario anónimo: permitido (registro público como Autor).
    - Usuario autenticado: solo Administrador o Miembro del Comité en su rol activo.
    """
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return True
        return resolve_request_active_role(request) in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE)
