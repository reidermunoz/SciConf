from rest_framework import permissions
from users.permissions import (
    ACTIVE_ROLE_ADMIN,
    ACTIVE_ROLE_AUTHOR,
    ACTIVE_ROLE_COMMITTEE,
    has_role,
    resolve_request_active_role,
)

ROLE_ADMIN = 'Administrador del Sistema'
ROLE_COMMITTEE = 'Miembro Comité Científico'
ROLE_AUTHOR = 'Autor'


class IsArticleAuthorOrReadOnly(permissions.BasePermission):
    """
    - Lectura (GET, HEAD, OPTIONS): Permitida para cualquier usuario autenticado.
    - Creación (POST): Permitida solo cuando el rol activo es 'Autor' o 'Administrador del Sistema'.
    - Modificación (PUT, PATCH, DELETE): Exclusivamente para el autor propietario del artículo.
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        
        # Si es solo lectura (listar / consultar), se permite a todos los autenticados
        if request.method in permissions.SAFE_METHODS:
            return True
        
        # Para crear artículo, debe actuar como Autor o Administrador
        if request.method == 'POST':
            return resolve_request_active_role(request) in (ACTIVE_ROLE_AUTHOR, ACTIVE_ROLE_ADMIN)
        
        # Para otros métodos (PUT, PATCH, DELETE), se delega a has_object_permission
        return True
    def has_object_permission(self, request, view, obj):

        # Lectura permitida a todos
        if request.method in permissions.SAFE_METHODS:
            return True

        # Solo el autor propietario puede modificar su propio artículo
        return obj.author == request.user

    
class IsCommitteeMemberOrAdmin(permissions.BasePermission):
    """
    Permiso exclusivo para Miembros del Comité Científico (y Administrador)
    actuando bajo su rol activo correspondiente.
    """
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        return resolve_request_active_role(request) in (ACTIVE_ROLE_COMMITTEE, ACTIVE_ROLE_ADMIN)


class IsSystemAdmin(permissions.BasePermission):
    """
    Permiso exclusivo para el Administrador del Sistema
    actuando bajo su rol activo correspondiente.
    """
    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        return resolve_request_active_role(request) == ACTIVE_ROLE_ADMIN