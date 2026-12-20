from django.contrib.auth.password_validation import validate_password as django_validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from .models import User, Role
from .permissions import (
    ACTIVE_ROLE_ADMIN,
    ACTIVE_ROLE_COMMITTEE,
    ADMIN,
    resolve_request_active_role,
)


def _has_other_admin(exclude_user_id=None):
    qs = User.objects.filter(roles__name=ADMIN)
    if exclude_user_id is not None:
        qs = qs.exclude(id=exclude_user_id)
    return qs.exists()


def resolve_user_avatar_url(avatar_value, request=None):
    """
    Normaliza el valor de la foto de perfil de un usuario:
    - Si es un Data URL (`data:image/...`) o una URL absoluta (`http://`, `https://`), la devuelve intacta.
    - Si es una ruta relativa (`/media/...`), construye la URL absoluta usando `request.build_absolute_uri`.
    """
    if not avatar_value:
        return ""
    val = str(avatar_value).strip()
    if not val:
        return ""
    if val.startswith(("data:", "http://", "https://")):
        return val
    if request is not None:
        return request.build_absolute_uri(val if val.startswith("/") else f"/{val}")
    return val


class RoleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = '__all__'

class UserSerializer(serializers.ModelSerializer):
    # La contraseña se recibe al crear o actualizar pero nunca se devuelve en las respuestas
    password = serializers.CharField(write_only=True, required=False, allow_blank=True)
    current_password = serializers.CharField(write_only=True, required=False, allow_blank=True)

    # Muestra los roles al leer, acepta una lista de IDs de roles al escribir.
    roles_detail = RoleSerializer(source='roles', many=True, read_only=True)
    roles = serializers.PrimaryKeyRelatedField(
        queryset=Role.objects.all(),
        many=True,
        required=False
    )
    pending_reviews_count = serializers.SerializerMethodField()
    completed_reviews_count = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'username', 'email', 'password', 'current_password', 'first_name', 'last_name',
            'phone', 'institution', 'avatar', 'expertise_lines', 'roles', 'roles_detail', 'is_active',
            'pending_reviews_count', 'completed_reviews_count',
        ]

    def get_pending_reviews_count(self, obj):
        if hasattr(obj, 'pending_reviews_count'):
            return obj.pending_reviews_count
        return obj.article_reviews.filter(is_approved__isnull=True).count()

    def get_completed_reviews_count(self, obj):
        if hasattr(obj, 'completed_reviews_count'):
            return obj.completed_reviews_count
        return obj.article_reviews.filter(is_approved__isnull=False).count()

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        data['avatar'] = resolve_user_avatar_url(data.get('avatar'), request=request)
        return data

    def validate_password(self, value):
        if value:
            if len(value) < 8:
                raise serializers.ValidationError('La contraseña debe tener mínimo 8 caracteres.')
            try:
                django_validate_password(value, user=self.instance)
            except DjangoValidationError as exc:
                raise serializers.ValidationError(list(exc.messages))
        return value

    def validate_expertise_lines(self, value):
        if value is None:
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError('Las líneas temáticas de experticia deben enviarse como una lista.')
        from articles.models import ThematicLine
        valid_values = {choice[0] for choice in ThematicLine.choices}
        cleaned = []
        for item in value:
            if not isinstance(item, str) or item not in valid_values:
                raise serializers.ValidationError(
                    f'Línea temática no válida: "{item}".'
                )
            if item not in cleaned:
                cleaned.append(item)
        return cleaned

    def validate(self, attrs):
        if not self.instance and not attrs.get('password'):
            raise serializers.ValidationError({'password': 'La contraseña es requerida al crear un usuario.'})
        if self.instance and attrs.get('password'):
            request = self.context.get('request')
            if request and request.user == self.instance:
                current_password = attrs.get('current_password')
                if not current_password:
                    raise serializers.ValidationError({'current_password': 'Debes ingresar tu contraseña actual.'})
                if not self.instance.check_password(current_password):
                    raise serializers.ValidationError({'current_password': 'La contraseña actual es incorrecta.'})
        return attrs

    def create(self, validated_data):
        roles = validated_data.pop('roles', [])
        request = self.context.get('request')
        active_role = resolve_request_active_role(request) if request else None
        is_admin = active_role == ACTIVE_ROLE_ADMIN
        is_committee = active_role == ACTIVE_ROLE_COMMITTEE

        if is_admin:
            if any(role.name == ADMIN for role in roles) and _has_other_admin():
                raise serializers.ValidationError({
                    'roles': 'Solo puede existir un Administrador del Sistema.'
                })
            chosen_roles = roles
        elif is_committee:
            if any(role.name == ADMIN for role in roles):
                raise serializers.ValidationError({
                    'roles': 'Los miembros del comité científico no pueden asignar el rol de Administrador del Sistema.'
                })
            chosen_roles = roles
        else:
            # Registro público anónimo: siempre activo y con rol Autor
            validated_data['is_active'] = True
            chosen_roles = []

        # Si no es Admin/Comité, o no se enviaron roles, se asigna 'Autor' por defecto
        if not chosen_roles:
            try:
                chosen_roles = [Role.objects.get(name='Autor')]
            except Role.DoesNotExist:
                chosen_roles = []

        user = User.objects.create_user(**validated_data)
        if chosen_roles:
            user.roles.set(chosen_roles)
        return user

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        validated_data.pop('current_password', None)
        roles = validated_data.pop('roles', None)

        if roles is not None:
            wants_admin = any(role.name == ADMIN for role in roles)
            currently_admin = instance.roles.filter(name=ADMIN).exists()
            if wants_admin and _has_other_admin(exclude_user_id=instance.id):
                raise serializers.ValidationError({
                    'roles': 'Solo puede existir un Administrador del Sistema.'
                })
            if currently_admin and not wants_admin and not _has_other_admin(exclude_user_id=instance.id):
                raise serializers.ValidationError({
                    'roles': 'Debe permanecer al menos un Administrador del Sistema.'
                })

        user = super().update(instance, validated_data)
        if roles is not None:
            user.roles.set(roles)
        if password:
            user.set_password(password)
            user.save()
        return user
