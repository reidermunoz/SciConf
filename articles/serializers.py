from datetime import timedelta
from rest_framework import serializers
from .models import (
    Conference, Article, ArticleCoAuthor, ArticleVersion, ArticleReview, ConferenceDeadline,
    ConferenceScheduleConfig, Room, AgendaSession, AgendaSlot, AgendaStatus, Notification,
)
from .services import (
    validate_session_rules, validate_slot_rules, times_overlap, resolve_request_conference,
)
from django.contrib.auth import get_user_model
from users.permissions import (
    ACTIVE_ROLE_ADMIN,
    ACTIVE_ROLE_COMMITTEE,
    resolve_request_active_role,
)
from users.serializers import resolve_user_avatar_url

User = get_user_model()

class ConferenceSerializer(serializers.ModelSerializer):
    articles_count = serializers.SerializerMethodField()
    agenda_status = serializers.SerializerMethodField()

    class Meta:
        model = Conference
        fields = [
            'id', 'name', 'year', 'description', 'is_active',
            'articles_count', 'agenda_status', 'created_at', 'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def get_articles_count(self, obj):
        if hasattr(obj, 'active_articles_count'):
            return obj.active_articles_count
        return obj.articles.filter(is_active=True).count()

    def get_agenda_status(self, obj):
        schedule_cfg = getattr(obj, 'schedule_config', None)
        if schedule_cfg:
            return schedule_cfg.agenda_status
        return AgendaStatus.BORRADOR

    def validate_year(self, value):
        if value < 2000 or value > 2100:
            raise serializers.ValidationError('El año de la conferencia debe estar entre 2000 y 2100.')
        return value


class ConferenceDeadlineSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConferenceDeadline
        fields = '__all__'
        read_only_fields = ['conference']

    def validate_copyright_template(self, value):
        if value and not value.name.lower().endswith('.pdf'):
            raise serializers.ValidationError('La plantilla de copyright debe estar en formato PDF (.pdf).')
        return value

    def validate(self, attrs):
        submissions = attrs.get('submissions_deadline', getattr(self.instance, 'submissions_deadline', None))
        reviews = attrs.get('reviews_deadline', getattr(self.instance, 'reviews_deadline', None))
        corrections = attrs.get('corrections_deadline', getattr(self.instance, 'corrections_deadline', None))
        final = attrs.get('final_deadline', getattr(self.instance, 'final_deadline', None))

        if submissions and reviews and reviews <= submissions:
            raise serializers.ValidationError({
                'reviews_deadline': 'La fecha límite de revisiones debe ser posterior al cierre de postulaciones.'
            })
        if reviews and corrections and corrections <= reviews:
            raise serializers.ValidationError({
                'corrections_deadline': 'La fecha límite de correcciones debe ser posterior al cierre de revisiones.'
            })
        if corrections and final and final <= corrections:
            raise serializers.ValidationError({
                'final_deadline': 'La fecha límite de versión final debe ser posterior al cierre de correcciones.'
            })
        return attrs

class ArticleVersionSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleVersion
        fields = ['id', 'article', 'version_type', 'file', 'copyright_file', 'created_at']
        read_only_fields = ['created_at']

class ArticleReviewSerializer(serializers.ModelSerializer):
    evaluator_name = serializers.SerializerMethodField()
    evaluator_avatar = serializers.SerializerMethodField()
    article_title = serializers.CharField(source='article.title', read_only=True)
    article_status = serializers.CharField(source='article.status', read_only=True)
    article_thematic_line = serializers.CharField(source='article.thematic_line', read_only=True)
    article_abstract = serializers.CharField(source='article.abstract', read_only=True)
    article_keywords = serializers.CharField(source='article.keywords', read_only=True)
    article_versions = ArticleVersionSerializer(source='article.versions', many=True, read_only=True)
    other_reviews = serializers.SerializerMethodField()
    presentation_endorsements_count = serializers.SerializerMethodField()
    presentation_votes_count = serializers.SerializerMethodField()
    publication_endorsed_by = serializers.SerializerMethodField()

    class Meta:
        model = ArticleReview
        fields = [
            'id', 'article', 'article_title', 'article_status', 'article_thematic_line',
            'article_abstract', 'article_keywords', 'article_versions',
            'evaluator', 'evaluator_name', 'evaluator_avatar',
            'originality_score', 'relevance_score', 'technical_quality_score',
            'comments', 'is_approved', 'reviewed_at',
            'presentation_endorsement', 'presentation_decision', 'presentation_endorsed_at',
            'presentation_endorsements_count', 'presentation_votes_count',
            'publication_endorsement', 'publication_endorsed_at', 'publication_endorsed_by',
            'other_reviews',
        ]
        read_only_fields = [
            'article', 'evaluator', 'reviewed_at',
            'presentation_endorsed_at', 'publication_endorsed_at'
        ]

    def get_evaluator_name(self, obj):
        return obj.evaluator.get_full_name() or obj.evaluator.username

    def get_evaluator_avatar(self, obj):
        return resolve_user_avatar_url(
            getattr(obj.evaluator, 'avatar', None),
            request=self.context.get('request'),
        )

    def get_presentation_endorsements_count(self, obj):
        return sum(1 for r in obj.article.reviews.all() if r.presentation_endorsement)

    def get_presentation_votes_count(self, obj):
        return sum(1 for r in obj.article.reviews.all() if r.presentation_decision is not None)

    def get_publication_endorsed_by(self, obj):
        for r in obj.article.reviews.all():
            if r.publication_endorsement:
                return r.evaluator.get_full_name() or r.evaluator.username
        return None

    def get_other_reviews(self, obj):
        # Solo visible después de que el jurado actual envíe su evaluación inicial
        if obj.is_approved is None:
            return []
        request = self.context.get('request')
        active_role = resolve_request_active_role(request) if request else None
        if request and active_role not in (ACTIVE_ROLE_ADMIN, ACTIVE_ROLE_COMMITTEE):
            return []
        # Si el usuario autenticado es Comité (no Admin) y está asignado con evaluación pendiente en este artículo, ocultar pares
        if request and request.user and active_role == ACTIVE_ROLE_COMMITTEE:
            own_pending = any(
                r.evaluator_id == request.user.id and r.is_approved is None
                for r in obj.article.reviews.all()
            )
            if own_pending:
                return []
        peers = [
            r for r in obj.article.reviews.all()
            if r.id != obj.id and r.is_approved is not None
        ]
        return [
            {
                'id': r.id,
                'evaluator_name': r.evaluator.get_full_name() or r.evaluator.username,
                'evaluator_avatar': resolve_user_avatar_url(
                    getattr(r.evaluator, 'avatar', None),
                    request=request,
                ),
                'originality_score': r.originality_score,
                'relevance_score': r.relevance_score,
                'technical_quality_score': r.technical_quality_score,
                'comments': r.comments,
                'is_approved': r.is_approved,
                'reviewed_at': r.reviewed_at,
            }
            for r in peers
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get('request')
        user = request.user if request else None
        has_evaluated = instance.is_approved is not None
        data['has_evaluated'] = has_evaluated
        data['is_hidden_until_own_vote'] = False

        if user:
            active_role = resolve_request_active_role(request)
            is_admin = active_role == ACTIVE_ROLE_ADMIN
            is_committee = active_role == ACTIVE_ROLE_COMMITTEE
            # Oculta siempre la identidad de los jurados cuando el rol activo es Autor
            if not is_admin and not is_committee:
                data.pop('evaluator', None)
                data['evaluator_name'] = None
                data['evaluator_avatar'] = None
                data['publication_endorsed_by'] = None
                data['other_reviews'] = []
            # Si es Comité (no Admin) y es jurado del artículo sin haber votado, oculta evaluaciones de pares
            elif not is_admin and instance.evaluator_id != user.id:
                own_pending = any(
                    r.evaluator_id == user.id and r.is_approved is None
                    for r in instance.article.reviews.all()
                )
                if own_pending:
                    data['is_hidden_until_own_vote'] = True
                    data['originality_score'] = None
                    data['relevance_score'] = None
                    data['technical_quality_score'] = None
                    data['comments'] = None
                    data['is_approved'] = None
                    data['reviewed_at'] = None
                    data['other_reviews'] = []
        return data


class ArticleCoAuthorSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleCoAuthor
        fields = ['id', 'first_name', 'last_name', 'email', 'university']


class ArticleSerializer(serializers.ModelSerializer):
    author_name = serializers.SerializerMethodField()
    author_email = serializers.EmailField(source='author.email', read_only=True)
    author_institution = serializers.CharField(source='author.institution', read_only=True)
    author_avatar = serializers.SerializerMethodField()
    versions = ArticleVersionSerializer(many=True, read_only=True)
    coauthors = ArticleCoAuthorSerializer(many=True, read_only=True)
    reviews = ArticleReviewSerializer(many=True, read_only=True)

    class Meta:
        model = Article
        fields = [
            'id', 'conference', 'title', 'abstract', 'keywords', 'thematic_line',
            'author', 'author_name', 'author_email', 'author_institution', 'author_avatar',
            'status', 'is_active', 'deactivation_reason', 'created_at', 'updated_at',
            'versions', 'coauthors', 'reviews'
        ]
        read_only_fields = [
            'conference', 'author', 'author_name', 'author_email', 'author_institution', 'author_avatar', 'status',
            'is_active', 'deactivation_reason', 'created_at', 'updated_at'
        ]
        
    def get_author_name(self, obj):
        return obj.author.get_full_name() or obj.author.username

    def get_author_avatar(self, obj):
        return resolve_user_avatar_url(
            getattr(obj.author, 'avatar', None),
            request=self.context.get('request'),
        )


class ConferenceScheduleConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConferenceScheduleConfig
        fields = [
            'id', 'conference', 'start_date', 'end_date',
            'daily_start_time', 'daily_end_time',
            'lunch_start_time', 'lunch_end_time',
            'presentation_duration_minutes',
            'agenda_status', 'published_at',
        ]
        read_only_fields = ['conference', 'published_at']

    def validate(self, attrs):
        start_date = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end_date = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        daily_start = attrs.get('daily_start_time', getattr(self.instance, 'daily_start_time', None))
        daily_end = attrs.get('daily_end_time', getattr(self.instance, 'daily_end_time', None))
        lunch_start = attrs.get('lunch_start_time', getattr(self.instance, 'lunch_start_time', None))
        lunch_end = attrs.get('lunch_end_time', getattr(self.instance, 'lunch_end_time', None))
        duration = attrs.get(
            'presentation_duration_minutes',
            getattr(self.instance, 'presentation_duration_minutes', 45)
        )

        if start_date and end_date and start_date > end_date:
            raise serializers.ValidationError({
                'end_date': 'La fecha de finalización debe ser igual o posterior a la fecha de inicio.'
            })
        if start_date and start_date.weekday() >= 5:
            raise serializers.ValidationError({
                'start_date': 'La conferencia debe realizarse en días hábiles de lunes a viernes.'
            })
        if end_date and end_date.weekday() >= 5:
            raise serializers.ValidationError({
                'end_date': 'La fecha de finalización debe caer entre lunes y viernes.'
            })
        if start_date and end_date:
            span_days = (end_date - start_date).days
            if span_days > 4 or any(
                (start_date + timedelta(days=offset)).weekday() >= 5
                for offset in range(span_days + 1)
            ):
                raise serializers.ValidationError({
                    'end_date': 'El rango de la conferencia debe corresponder a una semana hábil de lunes a viernes.'
                })
        if daily_start and daily_end and daily_start >= daily_end:
            raise serializers.ValidationError({
                'daily_end_time': 'La hora de fin de la jornada diaria debe ser posterior a la hora de inicio.'
            })
        if lunch_start and lunch_end and lunch_start >= lunch_end:
            raise serializers.ValidationError({
                'lunch_end_time': 'La hora de fin de almuerzo debe ser posterior a la hora de inicio.'
            })
        if daily_start and daily_end and lunch_start and lunch_end:
            if lunch_start < daily_start or lunch_end > daily_end:
                raise serializers.ValidationError({
                    'lunch_start_time': 'El horario de almuerzo debe estar dentro de la jornada diaria.'
                })
        if duration is not None and (int(duration) < 10 or int(duration) > 240):
            raise serializers.ValidationError({
                'presentation_duration_minutes': 'La duración de cada ponencia debe estar entre 10 y 240 minutos.'
            })
        return attrs


class RoomSerializer(serializers.ModelSerializer):
    class Meta:
        model = Room
        fields = ['id', 'conference', 'name', 'capacity', 'is_active']
        read_only_fields = ['conference']

    def validate_capacity(self, value):
        if value <= 0:
            raise serializers.ValidationError('La capacidad de la sala debe ser mayor que cero.')
        return value

    def validate_name(self, value):
        clean_name = (value or '').strip()
        request = self.context.get('request')
        conf = (
            getattr(self.instance, 'conference', None)
            if self.instance
            else resolve_request_conference(request)
        )
        qs = Room.objects.filter(conference=conf, name__iexact=clean_name)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError('Ya existe una sala con este nombre en esta edición.')
        return clean_name


class AgendaSlotSerializer(serializers.ModelSerializer):
    article_title = serializers.CharField(source='article.title', read_only=True)
    article_abstract = serializers.CharField(source='article.abstract', read_only=True)
    article_keywords = serializers.CharField(source='article.keywords', read_only=True)
    article_thematic_line = serializers.CharField(source='article.thematic_line', read_only=True)
    article_status = serializers.CharField(source='article.status', read_only=True)
    author_id = serializers.IntegerField(source='article.author_id', read_only=True)
    author_name = serializers.SerializerMethodField()
    author_email = serializers.EmailField(source='article.author.email', read_only=True)
    author_avatar = serializers.SerializerMethodField()
    coauthors = ArticleCoAuthorSerializer(source='article.coauthors', many=True, read_only=True)
    session_title = serializers.CharField(source='session.title', read_only=True)
    session_date = serializers.DateField(source='session.date', read_only=True)
    room_id = serializers.IntegerField(source='session.room_id', read_only=True)
    room_name = serializers.CharField(source='session.room.name', read_only=True)

    class Meta:
        model = AgendaSlot
        fields = [
            'id', 'session', 'session_title', 'session_date',
            'room_id', 'room_name',
            'article', 'article_title', 'article_abstract', 'article_keywords',
            'article_thematic_line', 'article_status',
            'author_id', 'author_name', 'author_email', 'author_avatar', 'coauthors',
            'presenter', 'start_time', 'end_time', 'order',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['created_at', 'updated_at']

    def get_author_name(self, obj):
        return obj.article.author.get_full_name() or obj.article.author.username

    def get_author_avatar(self, obj):
        return resolve_user_avatar_url(
            getattr(obj.article.author, 'avatar', None),
            request=self.context.get('request'),
        )

    def validate(self, attrs):
        session = attrs.get('session', getattr(self.instance, 'session', None))
        article = attrs.get('article', getattr(self.instance, 'article', None))
        start_time = attrs.get('start_time', getattr(self.instance, 'start_time', None))
        end_time = attrs.get('end_time', getattr(self.instance, 'end_time', None))
        presenter = attrs.get('presenter', getattr(self.instance, 'presenter', ''))

        if not presenter and article:
            presenter = article.author.get_full_name() or article.author.username
            attrs['presenter'] = presenter

        ok, err_msg = validate_slot_rules(
            session=session,
            article=article,
            start_time=start_time,
            end_time=end_time,
            presenter=presenter,
            instance=self.instance,
        )
        if not ok:
            raise serializers.ValidationError({'error': err_msg})
        return attrs


class NotificationSerializer(serializers.ModelSerializer):
    article_title = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = [
            'id', 'recipient', 'target_role', 'article', 'article_title',
            'type', 'title', 'message', 'is_read', 'created_at',
        ]
        read_only_fields = fields

    def get_article_title(self, obj):
        return obj.article.title if obj.article_id and obj.article else None


class AgendaSessionSerializer(serializers.ModelSerializer):
    room_name = serializers.CharField(source='room.name', read_only=True)
    room_capacity = serializers.IntegerField(source='room.capacity', read_only=True)
    slots = AgendaSlotSerializer(many=True, read_only=True)

    class Meta:
        model = AgendaSession
        fields = [
            'id', 'conference', 'title', 'thematic_line',
            'room', 'room_name', 'room_capacity',
            'date', 'start_time', 'end_time',
            'slots', 'created_at', 'updated_at',
        ]
        read_only_fields = ['conference', 'created_at', 'updated_at']

    def validate(self, attrs):
        room = attrs.get('room', getattr(self.instance, 'room', None))
        session_date = attrs.get('date', getattr(self.instance, 'date', None))
        start_time = attrs.get('start_time', getattr(self.instance, 'start_time', None))
        end_time = attrs.get('end_time', getattr(self.instance, 'end_time', None))
        thematic_line = attrs.get('thematic_line', getattr(self.instance, 'thematic_line', None))

        ok, err_msg = validate_session_rules(
            room=room,
            session_date=session_date,
            start_time=start_time,
            end_time=end_time,
            thematic_line=thematic_line,
            instance=self.instance,
        )
        if not ok:
            raise serializers.ValidationError({'error': err_msg})
        return attrs